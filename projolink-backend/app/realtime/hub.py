"""In-process WebSocket hub. Every UI client gets live room/alert/command events."""

import logging
from collections import deque
from dataclasses import dataclass, field

from fastapi import WebSocket
from fastapi.encoders import jsonable_encoder

log = logging.getLogger("projolink.ws")


@dataclass(eq=False)
class Client:
    ws: WebSocket
    user_id: int
    topic_filter: str | None = None  # only for the MQTT debug stream
    paused: bool = False
    extra: dict = field(default_factory=dict)


class Hub:
    def __init__(self) -> None:
        self.clients: set[Client] = set()
        self.debug_clients: set[Client] = set()
        self.mqtt_buffer: deque[dict] = deque(maxlen=500)  # raw MQTT messages for the Technical log

    async def broadcast(self, event: str, data) -> None:
        payload = jsonable_encoder({"type": event, "data": data}, by_alias=True)
        for client in list(self.clients):
            try:
                await client.ws.send_json(payload)
            except Exception:  # noqa: BLE001
                self.clients.discard(client)

    async def push_mqtt(self, message: dict) -> None:
        self.mqtt_buffer.appendleft(message)
        for client in list(self.debug_clients):
            if client.paused or not topic_matches(client.topic_filter, message["topic"]):
                continue
            try:
                await client.ws.send_json({"type": "mqtt.message", "data": message})
            except Exception:  # noqa: BLE001
                self.debug_clients.discard(client)


def topic_matches(pattern: str | None, topic: str) -> bool:
    """MQTT wildcard match: '+' = one level, '#' = rest. Empty pattern matches all."""
    if not pattern:
        return True
    p_parts, t_parts = pattern.strip().lower().split("/"), topic.lower().split("/")
    for i, part in enumerate(p_parts):
        if part == "#":
            return True
        if i >= len(t_parts) or (part != "+" and part != t_parts[i]):
            return False
    return len(p_parts) == len(t_parts)


hub = Hub()
