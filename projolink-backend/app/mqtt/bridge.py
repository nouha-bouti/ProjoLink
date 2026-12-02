"""
Single long-lived MQTT connection: subscribes to all gateway topics and publishes commands.

Adapter + Singleton: the rest of the backend only sees `bridge.publish(topic, dict)` and
`bridge.connected`; aiomqtt details (reconnect, TLS, per-room queues) stay in this file.
Inbound messages are handed to app/mqtt/inbound.py, which calls the services.
"""

import asyncio
import json
import logging
import ssl
from datetime import datetime

import aiomqtt

from app.core.config import settings
from app.core.security import utcnow
from app.mqtt import topics
from app.realtime.hub import hub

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
        from app.mqtt import inbound  # imported late: services import this module to publish

        while True:
            kind, payload = await queue.get()
            try:
                await inbound.room_message(room_id, kind, payload)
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
        from app.mqtt import inbound

        try:
            await inbound.other_message(parts, payload)
        except Exception:  # noqa: BLE001
            log.exception("Failed to handle MQTT message on %s", topic)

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
