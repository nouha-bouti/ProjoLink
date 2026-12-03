"""
Strategy pattern + registry: one small class per gateway message type.

    projolink/b04/heartbeat  ──► HeartbeatHandler   Wi-Fi signal, latency, firmware
    projolink/b04/status     ──► StatusHandler      the four LEDs in one message
    projolink/b04/net        ──► NetHandler         Internet test result
    projolink/b04/projector  ──► ProjectorHandler   PJLink answer
    projolink/b04/session    ──► SessionHandler     teacher connected or not

Each handler reads its payload, updates the room's telemetry and returns the LED changes
(e.g. {"projector": "fault"}). The state engine does the rest (events, incidents, alerts) the
same way for every type. Supporting a new message type = one new class with @register;
the engine and the bridge do not change (open/closed principle).
"""

from abc import ABC, abstractmethod
from datetime import datetime

from app.models import Room

Changes = dict[str, str]


class RoomMessageHandler(ABC):
    kind: str

    @abstractmethod
    def apply(self, room: Room, payload: dict, now: datetime) -> Changes:
        """Update room.state from the payload and return the LED changes it implies."""


HANDLERS: dict[str, RoomMessageHandler] = {}


def register(cls: type[RoomMessageHandler]) -> type[RoomMessageHandler]:
    HANDLERS[cls.kind] = cls()
    return cls


def handler_for(kind: str) -> RoomMessageHandler | None:
    return HANDLERS.get(kind)


@register
class HeartbeatHandler(RoomMessageHandler):
    kind = "heartbeat"

    def apply(self, room: Room, payload: dict, now: datetime) -> Changes:
        st = room.state
        st.wifi_signal_dbm = payload.get("rssi", st.wifi_signal_dbm)
        st.wifi_channel = payload.get("ch", st.wifi_channel)
        st.latency_ms = payload.get("latency_ms", st.latency_ms)
        gw = room.gateway
        if gw is not None:
            gw.last_seen_at = now
            if payload.get("ver") and payload["ver"] != gw.firmware_version:
                gw.firmware_version = payload["ver"]
                gw.firmware_updated_at = now
            gw.ip = payload.get("ip", gw.ip)
        return {}


@register
class StatusHandler(RoomMessageHandler):
    kind = "status"

    def apply(self, room: Room, payload: dict, now: datetime) -> Changes:
        changes: Changes = {}
        for key, comp in (("inet", "internet"), ("proj", "projector")):
            if payload.get(key) in ("ok", "fault"):
                changes[comp] = payload[key]
        if payload.get("sess") in ("active", "idle"):
            changes["session"] = payload["sess"]
        if payload.get("wifi") in ("ok", "interference"):
            changes["wifi"] = payload["wifi"]
        return changes


@register
class NetHandler(RoomMessageHandler):
    kind = "net"

    def apply(self, room: Room, payload: dict, now: datetime) -> Changes:
        st = room.state
        ok = payload.get("dns", "ok") == "ok" and payload.get("loss", 0) < 100
        st.internet_ok = ok
        st.internet_latency_ms = payload.get("latency_ms")
        st.internet_error = None if ok else ("DNS timeout" if payload.get("dns") == "timeout" else f"Packet loss {payload.get('loss')}%")
        return {"internet": "ok" if ok else "fault"}


@register
class ProjectorHandler(RoomMessageHandler):
    kind = "projector"

    def apply(self, room: Room, payload: dict, now: datetime) -> Changes:
        ok = payload.get("pjlink") == "ok"
        if ok:
            room.state.projector_detail = f"PJLink OK · power {payload.get('power', '?')} · input {payload.get('input', '?')}"
        else:
            room.state.projector_detail = "No reply on PJLink (port 4352)"
        return {"projector": "ok" if ok else "fault"}


@register
class SessionHandler(RoomMessageHandler):
    kind = "session"

    def apply(self, room: Room, payload: dict, now: datetime) -> Changes:
        return {"session": "active" if payload.get("active") else "idle"}
