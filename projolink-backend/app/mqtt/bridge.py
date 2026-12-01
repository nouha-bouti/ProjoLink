"""Single long-lived MQTT connection: subscribes to all gateway topics and publishes commands."""

import asyncio
import json
import logging
import ssl
from datetime import datetime

import aiomqtt

from app.core.config import settings
from app.core.security import utcnow
from app.db.session import SessionLocal
from app.models import CommandTarget, CompatibilityRun
from app.mqtt import topics
from app.realtime.hub import hub
from app.services import state_engine

log = logging.getLogger("projolink.mqtt")


class MqttBridge:
    def __init__(self) -> None:
        self.client: aiomqtt.Client | None = None
        self.connected = False
        self.last_message_at: datetime | None = None
        self._task: asyncio.Task | None = None
        # One queue + worker per room: rooms are processed in parallel, each room in order.
        self._queues: dict[str, asyncio.Queue] = {}
        self._workers: dict[str, asyncio.Task] = {}

    # ---- lifecycle -------------------------------------------------------
    def start(self) -> None:
        if settings.MQTT_ENABLED:
            self._task = asyncio.create_task(self._run(), name="mqtt-bridge")

    async def stop(self) -> None:
        tasks = [t for t in [self._task, *self._workers.values()] if t]
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

    def _enqueue(self, room_id: str, kind: str, payload) -> None:
        queue = self._queues.get(room_id)
        if queue is None:
            queue = self._queues[room_id] = asyncio.Queue(maxsize=200)
            self._workers[room_id] = asyncio.create_task(self._room_worker(room_id, queue), name=f"mqtt-{room_id}")
        if queue.full():
            queue.get_nowait()  # drop the oldest message rather than block the whole bridge
        queue.put_nowait((kind, payload))

    async def _room_worker(self, room_id: str, queue: asyncio.Queue) -> None:
        while True:
            kind, payload = await queue.get()
            try:
                async with SessionLocal() as db:
                    if kind == "availability":
                        room = await state_engine.get_room_with_state(db, room_id)
                        if room:
                            alerts = await state_engine.apply_changes(db, room, {"gateway": "fault"}, source="mqtt")
                            await db.commit()
                            state_engine.remember_gateway(room_id, ok=False)
                            await state_engine.notify_alerts(db, room, alerts)
                            await state_engine.publish_room(room, alerts)
                    else:
                        await state_engine.handle_room_message(db, room_id, kind, payload)
            except Exception:  # noqa: BLE001
                log.exception("Failed to process %s for %s", kind, room_id)

    def _tls_context(self) -> ssl.SSLContext | None:
        if not settings.MQTT_TLS:
            return None
        ctx = ssl.create_default_context(cafile=settings.MQTT_CA_FILE) if settings.MQTT_CA_FILE else ssl.create_default_context()
        return ctx

    async def _run(self) -> None:
        backoff = 2
        while True:
            try:
                async with aiomqtt.Client(
                    hostname=settings.MQTT_HOST,
                    port=settings.MQTT_PORT,
                    username=settings.MQTT_USERNAME,
                    password=settings.MQTT_PASSWORD,
                    identifier=settings.MQTT_CLIENT_ID,
                    tls_context=self._tls_context(),
                    keepalive=30,
                ) as client:
                    self.client = client
                    self.connected = True
                    backoff = 2
                    log.info("MQTT connected to %s:%s", settings.MQTT_HOST, settings.MQTT_PORT)
                    await hub.broadcast("broker.status", {"online": True})
                    await client.subscribe(f"{topics.P}/#", qos=1)
                    async for message in client.messages:
                        await self._on_message(message)
            except asyncio.CancelledError:
                raise
            except aiomqtt.MqttError as exc:
                log.warning("MQTT connection lost: %s (retry in %ss)", exc, backoff)
            except Exception:  # noqa: BLE001
                log.exception("MQTT bridge crashed; restarting")
            finally:
                if self.connected:
                    self.connected = False
                    self.client = None
                    await hub.broadcast("broker.status", {"online": False})
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, 30)

    # ---- inbound ---------------------------------------------------------
    async def _on_message(self, message: aiomqtt.Message) -> None:
        topic = str(message.topic)
        raw = message.payload.decode("utf-8", "replace") if isinstance(message.payload, (bytes, bytearray)) else str(message.payload)
        self.last_message_at = utcnow()
        await hub.push_mqtt({
            "id": f"{self.last_message_at.timestamp():.6f}",
            "timestamp": self.last_message_at.isoformat(),
            "topic": topic,
            "qos": message.qos,
            "retained": bool(message.retain),
            "payload": raw,
        })

        parts = topic.split("/")
        if len(parts) < 3 or parts[0] != topics.P:
            return
        try:
            payload = json.loads(raw) if raw.strip().startswith(("{", "[")) else raw.strip()
        except json.JSONDecodeError:
            log.debug("Non-JSON payload on %s", topic)
            return

        room_id, kind = parts[1].upper(), parts[2]
        if parts[1] != "provision" and len(parts) == 3:
            if kind == "availability" and payload == "offline":
                self._enqueue(room_id, "availability", payload)
            elif kind in topics.ROOM_KINDS and kind != "availability" and isinstance(payload, dict):
                self._enqueue(room_id, kind, payload)
            return

        # Rare messages (acks, provisioning) are handled inline.
        try:
            async with SessionLocal() as db:
                if parts[1] == "provision":
                    if parts[2] == "announce" and isinstance(payload, dict):
                        await state_engine.handle_announce(db, payload)
                    elif len(parts) == 5 and parts[3] == "check" and parts[4] == "result" and isinstance(payload, dict):
                        await self._on_check_result(db, payload)
                elif kind == "cmd" and len(parts) == 4 and parts[3] == "ack" and isinstance(payload, dict):
                    await self._on_ack(db, room_id, payload)
        except Exception:  # noqa: BLE001
            log.exception("Failed to handle MQTT message on %s", topic)

    async def _on_ack(self, db, room_id: str, payload: dict) -> None:
        target = await db.get(CommandTarget, (int(payload.get("id", 0)), room_id))
        if target is None or target.status != "sent":
            return
        target.status = "confirmed" if payload.get("ok", True) else "failed"
        target.detail = payload.get("detail")
        target.acked_at = utcnow()
        await db.commit()
        await hub.broadcast("command.updated", {"commandId": target.command_id, "roomId": room_id,
                                                 "status": target.status, "detail": target.detail})

    async def _on_check_result(self, db, payload: dict) -> None:
        run = await db.get(CompatibilityRun, int(payload.get("run_id", 0)))
        if run is None or run.status != "running":
            return
        results = {**(run.results or {}), **(payload.get("results") or {})}
        run.results = results
        if all(c in results for c in run.checks):
            run.status = "fail" if any(results[c].get("status") == "fail" for c in run.checks) else "pass"
            run.finished_at = utcnow()
        await db.commit()
        await hub.broadcast("compatibility.updated", {"id": run.id, "status": run.status, "results": run.results})

    # ---- outbound --------------------------------------------------------
    async def publish(self, topic: str, payload: dict, *, qos: int = 1, retain: bool = False) -> bool:
        if not self.connected or self.client is None:
            return False
        try:
            await self.client.publish(topic, json.dumps(payload, default=str), qos=qos, retain=retain)
            return True
        except aiomqtt.MqttError as exc:
            log.warning("Publish to %s failed: %s", topic, exc)
            return False


bridge = MqttBridge()
