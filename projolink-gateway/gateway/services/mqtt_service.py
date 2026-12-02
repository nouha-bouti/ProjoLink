"""
IoT service: the gateway side of the MQTT contract in
projolink-backend/app/mqtt/topics.py.

Publishes (room ids lower-case):
    {p}/{room}/availability   "online" (retained) · "offline" = Last Will, sent by the broker if the box dies
    {p}/{room}/heartbeat      every HEARTBEAT_SEC
    {p}/{room}/status         retained, on every state change + with each heartbeat
    {p}/{room}/net            after each Internet check
    {p}/{room}/projector      after each projector check
    {p}/{room}/session        when the session starts/ends or the client count changes
    {p}/{room}/cmd/ack        answer to a console command
    {p}/provision/announce    every 10 s while the box is not yet assigned to a room
    {p}/provision/{mac}/check/result

Subscribes:
    {p}/{room}/cmd · {p}/config · {p}/provision/{mac}/assign · {p}/provision/{mac}/check

Reconnects forever with back-off (2 s → 30 s). The routing code (`on_message`) does not
depend on aiomqtt so it is unit-tested with a fake client.
"""

from __future__ import annotations

import asyncio
import json
import logging
import ssl
import time
from typing import TYPE_CHECKING, Any, Callable

from gateway.config import FIRMWARE_VERSION, Settings
from gateway.managers.event_log import EventLog
from gateway.managers.health_manager import HealthManager

if TYPE_CHECKING:
    from gateway.managers.command_manager import CommandManager

log = logging.getLogger("projolink.service.mqtt")

ANNOUNCE_EVERY_SEC = 10


class MqttService:
    def __init__(self, settings: Settings, health: HealthManager, events: EventLog, mac: str, ip: str | None = None):
        self.s = settings
        self.health = health
        self.events = events
        self.mac = mac.lower()
        self.ip = ip
        self.commands: CommandManager | None = None    # set by the app (circular wiring)
        self.on_assigned: Callable[[str], None] | None = None
        self.room = settings.room or self._load_saved_room()
        self.client: Any = None
        self.connected = False
        self.disconnected_since: float | None = time.monotonic()
        self._reconnect = asyncio.Event()
        self._tasks: set[asyncio.Task] = set()
        health.subscribe(self._on_health_event)

    # ---- topics ----------------------------------------------------------------------
    @property
    def prefix(self) -> str:
        return self.s.MQTT_TOPIC_PREFIX

    def room_topic(self, kind: str) -> str:
        return f"{self.prefix}/{self.room}/{kind}"

    @property
    def provisioning(self) -> bool:
        return not self.room

    def subscriptions(self) -> list[str]:
        subs = [f"{self.prefix}/config",
                f"{self.prefix}/provision/{self.mac}/assign",
                f"{self.prefix}/provision/{self.mac}/check"]
        if self.room:
            subs.append(self.room_topic("cmd"))
        return subs

    # ---- room assignment (install wizard) ---------------------------------------------
    def _room_file(self):
        return self.s.state_dir / "room_id"

    def _load_saved_room(self) -> str:
        try:
            return self._room_file().read_text().strip().lower()
        except OSError:
            return ""

    def _save_room(self, room: str) -> None:
        self._room_file().write_text(room + "\n")

    # ---- publishing ------------------------------------------------------------------
    async def publish(self, topic: str, payload: Any, *, qos: int = 1, retain: bool = False) -> bool:
        if not self.connected or self.client is None:
            return False
        data = payload if isinstance(payload, str) else json.dumps(payload, separators=(",", ":"))
        try:
            await self.client.publish(topic, data, qos=qos, retain=retain)
            return True
        except Exception as exc:  # noqa: BLE001 - aiomqtt.MqttError, without importing aiomqtt here
            log.warning("Publish to %s failed: %s", topic, exc)
            return False

    async def publish_status(self) -> None:
        if self.room:
            await self.publish(self.room_topic("status"), self.health.status_payload(), retain=True)

    async def publish_heartbeat(self) -> None:
        if self.room:
            await self.publish(self.room_topic("heartbeat"), self.health.heartbeat_payload(), qos=0)

    async def publish_full_state(self) -> None:
        """Right after (re)connecting: everything the backend needs to rebuild the room."""
        if not self.room:
            return
        await self.publish(self.room_topic("availability"), "online", retain=True)
        await self.publish_heartbeat()
        await self.publish_status()
        for kind in ("net", "projector", "session"):
            if kind in self.health.last:
                await self.publish(self.room_topic(kind), self.health.last[kind])

    async def _on_health_event(self, event: str, data: dict) -> None:
        if event == "reading" and self.room:
            await self.publish(self.room_topic(data["kind"]), data["payload"])
        elif event == "state" and data["component"] != "gateway":
            await self.publish_status()

    # ---- inbound ---------------------------------------------------------------------
    async def on_message(self, topic: str, raw: bytes | str) -> None:
        text = raw.decode("utf-8", "replace") if isinstance(raw, (bytes, bytearray)) else str(raw)
        try:
            payload = json.loads(text) if text.strip() else {}
        except json.JSONDecodeError:
            log.debug("Ignoring non-JSON message on %s", topic)
            return
        if not isinstance(payload, dict):
            return

        if topic == f"{self.prefix}/config":
            self._apply_config(payload)
        elif self.room and topic == self.room_topic("cmd"):
            self._spawn(self._handle_command(payload))
        elif topic == f"{self.prefix}/provision/{self.mac}/assign":
            await self._handle_assign(payload)
        elif topic == f"{self.prefix}/provision/{self.mac}/check":
            self._spawn(self._handle_check(payload))

    def _apply_config(self, cfg: dict) -> None:
        if isinstance(cfg.get("internet_test_period_sec"), int) and cfg["internet_test_period_sec"] >= 10:
            self.s.INTERNET_TEST_PERIOD_SEC = cfg["internet_test_period_sec"]
        if isinstance(cfg.get("heartbeat_timeout_sec"), int) and cfg["heartbeat_timeout_sec"] >= 15:
            # At least 3 heartbeats per backend timeout window, so one lost packet is harmless.
            self.s.HEARTBEAT_SEC = min(self.s.HEARTBEAT_SEC, cfg["heartbeat_timeout_sec"] // 3)
        log.info("Config from backend: heartbeat %ss, Internet test every %ss",
                 self.s.HEARTBEAT_SEC, self.s.INTERNET_TEST_PERIOD_SEC)

    async def _handle_command(self, cmd: dict) -> None:
        if self.commands is None:
            return
        self.events.add("command", f"Command received: {cmd.get('action')}", id=cmd.get("id"))
        result = await self.commands.execute(cmd)
        if cmd.get("id"):  # id 0 = fire-and-forget (diagnostics, re-test after "Mark resolved")
            await self.publish(self.room_topic("cmd/ack"), {"id": cmd["id"], "ok": result.ok, "detail": result.detail})
        self.events.add("command", f"{cmd.get('action')} -> {'OK' if result.ok else 'FAIL'}", detail=result.detail)
        await self.publish_status()
        if result.followup is not None:
            await result.followup()

    async def _handle_assign(self, payload: dict) -> None:
        room = str(payload.get("room_id") or "").strip().lower()
        if not room or room == self.room:
            return
        log.info("Install wizard assigned this gateway (%s) to room %s", self.mac, room.upper())
        self.events.add("provision", f"Assigned to room {room.upper()}")
        self.room = room
        self._save_room(room)
        if self.on_assigned:
            self.on_assigned(room)
        self.request_reconnect_nowait()  # reconnect so the Last Will points at the room topic

    async def _handle_check(self, payload: dict) -> None:
        if self.commands is None:
            return
        results = await self.commands.run_checks(list(payload.get("checks") or []))
        await self.publish(f"{self.prefix}/provision/{self.mac}/check/result",
                           {"run_id": payload.get("run_id"), "results": results})

    def _spawn(self, coro) -> None:
        task = asyncio.create_task(coro)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    # ---- connection ------------------------------------------------------------------
    async def request_reconnect(self) -> None:
        self.request_reconnect_nowait()

    def request_reconnect_nowait(self) -> None:
        self._reconnect.set()

    def _tls_context(self) -> ssl.SSLContext | None:
        if not self.s.MQTT_TLS:
            return None
        return ssl.create_default_context(cafile=self.s.MQTT_CA_FILE or None)

    async def _set_connected(self, connected: bool, detail: str = "") -> None:
        if connected == self.connected:
            return
        self.connected = connected
        self.disconnected_since = None if connected else time.monotonic()
        self.events.add("broker", "Broker connected" if connected else "Broker connection lost", detail=detail)
        await self.health.set_gateway(connected, detail)

    async def _periodic(self) -> None:
        last_announce = 0.0
        while True:
            if self.room:
                await self.publish_heartbeat()
                await self.publish_status()
            elif time.monotonic() - last_announce >= ANNOUNCE_EVERY_SEC:
                last_announce = time.monotonic()
                await self.publish(f"{self.prefix}/provision/announce",
                                   {"mac": self.mac, "ver": FIRMWARE_VERSION, "ip": self.ip}, qos=0)
            await asyncio.sleep(self.s.HEARTBEAT_SEC if self.room else 1)

    async def _listen(self, client) -> None:
        async for message in client.messages:
            await self.on_message(str(message.topic), message.payload)

    async def run(self) -> None:
        import aiomqtt  # only needed on the real box / with a broker

        backoff = 2
        while True:
            will = aiomqtt.Will(self.room_topic("availability"), "offline", qos=1, retain=True) if self.room else None
            try:
                async with aiomqtt.Client(
                    hostname=self.s.MQTT_HOST, port=self.s.MQTT_PORT,
                    username=self.s.MQTT_USERNAME or None, password=self.s.MQTT_PASSWORD or None,
                    identifier=f"projolink-gw-{self.mac.replace(':', '')}",
                    tls_context=self._tls_context(), keepalive=30, will=will,
                ) as client:
                    self.client = client
                    self._reconnect.clear()
                    await self._set_connected(True, f"{self.s.MQTT_HOST}:{self.s.MQTT_PORT}")
                    backoff = 2
                    for topic in self.subscriptions():
                        await client.subscribe(topic, qos=1)
                    await self.publish_full_state()
                    log.info("MQTT connected to %s:%s as %s", self.s.MQTT_HOST, self.s.MQTT_PORT,
                             f"room {self.room.upper()}" if self.room else f"unclaimed box {self.mac}")
                    tasks = [asyncio.create_task(self._listen(client)), asyncio.create_task(self._periodic()),
                             asyncio.create_task(self._reconnect.wait())]
                    try:
                        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
                    finally:
                        for t in tasks:
                            t.cancel()
                    for t in done:
                        if not t.cancelled() and t.exception():
                            raise t.exception()
                    log.info("Reconnecting to the broker (requested)")
                    backoff = 0
            except asyncio.CancelledError:
                raise
            except aiomqtt.MqttError as exc:
                log.warning("MQTT connection lost: %s (retry in %ss)", exc, backoff)
                await self._set_connected(False, str(exc))
            except Exception as exc:  # noqa: BLE001
                log.exception("MQTT service crashed; restarting")
                await self._set_connected(False, str(exc))
            finally:
                self.client = None
            if backoff:
                await asyncio.sleep(backoff)
            backoff = min(max(backoff, 1) * 2, 30)
