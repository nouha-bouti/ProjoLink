"""
The heart of ProjoLink: turns gateway MQTT messages into LED state, events,
incidents and alerts. Used by the MQTT bridge, the watchdog and the API.
"""

import logging
import time
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import utcnow
from app.models import Alert, Gateway, Incident, IncidentTimeline, Room, RoomEvent, RoomState, RoomStateChange
from app.realtime.hub import hub
from app.services.diagnosis import ALERT_TEMPLATES, FAULT_TYPE_BY_COMPONENT, diagnose
from app.services.email import send_email_background
from app.services.serializers import alert_out, room_out
from app.services.settings_service import get_system_settings

log = logging.getLogger("projolink.engine")

LED_FIELDS = {
    "gateway": "gateway_led",
    "internet": "internet_led",
    "projector": "projector_led",
    "session": "session_led",
    "wifi": "wifi_status",
}
FAULT_VALUES = {"fault", "interference"}
FAULT_EVENT_TITLES = {
    "gateway": "Gateway heartbeat lost",
    "internet": "Campus Internet check failed",
    "projector": "Projector not answering (PJLink check failed)",
    "wifi": "Wi-Fi channel interference detected",
}
RECOVERY_EVENT_TITLES = {
    "gateway": "Gateway heartbeat restored",
    "internet": "Campus Internet check passed",
    "projector": "Projector answered PJLink again",
    "wifi": "Wi-Fi channel stable again",
}


async def get_room_with_state(db: AsyncSession, room_id: str) -> Room | None:
    room = (await db.execute(select(Room).where(Room.id == room_id))).unique().scalar_one_or_none()
    if room is not None and room.state is None:
        room.state = RoomState(room_id=room.id, last_payload={})
        await db.flush()
    return room


async def apply_changes(
    db: AsyncSession,
    room: Room,
    changes: dict[str, str],
    *,
    source: str = "mqtt",
    at: datetime | None = None,
    fault_started_at: datetime | None = None,
    actor_name: str | None = None,
    image_ready_sec: int | None = None,
) -> list[Alert]:
    """
    Apply LED/component changes, e.g. {"projector": "fault"}.
    Writes transitions, events, incidents and alerts. Caller commits, then calls `publish_room`.
    Returns alerts created so the caller can broadcast/e-mail them.
    """
    st = room.state
    now = at or utcnow()
    new_alerts: list[Alert] = []

    for component, new_value in changes.items():
        field = LED_FIELDS[component]
        old_value = getattr(st, field)
        if old_value == new_value:
            continue
        setattr(st, field, new_value)
        db.add(RoomStateChange(room_id=room.id, at=now, component=component,
                               old_value=old_value, new_value=new_value, source=source))

        if component == "session":
            title = "Teacher session started" if new_value == "active" else "Teacher session ended"
            db.add(RoomEvent(room_id=room.id, at=now, kind="session", title=title,
                             image_ready_sec=image_ready_sec if new_value == "active" else None))
            continue

        if new_value in FAULT_VALUES:
            new_alerts.append(await _open_fault(db, room, component, now, fault_started_at or now))
        else:
            await _close_fault(db, room, component, now, source, actor_name)

    # Fault-since = start of the oldest component still in fault.
    any_fault = any(getattr(st, LED_FIELDS[c]) in FAULT_VALUES for c in ("gateway", "internet", "projector"))
    if not any_fault:
        st.fault_since = None
    elif st.fault_since is None:
        st.fault_since = fault_started_at or now

    st.diagnosis_headline, st.diagnosis_next_step = diagnose(st.leds(), room.id, st.internet_error)
    st.updated_at = now
    return new_alerts


async def _open_fault(db: AsyncSession, room: Room, component: str, now: datetime, started_at: datetime) -> Alert:
    fault_type = FAULT_TYPE_BY_COMPONENT[component]
    tpl = ALERT_TEMPLATES[component]
    db.add(RoomEvent(room_id=room.id, at=now, kind="fault", title=FAULT_EVENT_TITLES[component]))

    incident = (
        await db.execute(
            select(Incident).where(
                Incident.room_id == room.id, Incident.fault_type == fault_type, Incident.resolved_at.is_(None)
            )
        )
    ).unique().scalar_one_or_none()
    if incident is None:
        # The gateway reports when IT first saw the fault ("since"). If someone marked the room fixed
        # and the same fault came back, the new incident starts when the previous one was closed,
        # not at the old "since" (otherwise every re-opened incident got the same start time and a
        # huge "detected after").
        last_resolved = (
            await db.execute(
                select(func.max(Incident.resolved_at)).where(
                    Incident.room_id == room.id, Incident.fault_type == fault_type
                )
            )
        ).scalar_one_or_none()
        if last_resolved is not None and started_at < last_resolved:
            started_at = last_resolved
        started_at = min(started_at, now)
        incident = Incident(room_id=room.id, fault_type=fault_type, started_at=started_at,
                            detected_at=now, resolution="open", timeline=[])
        detect_sec = int((now - started_at).total_seconds())
        incident.timeline.append(IncidentTimeline(at=started_at, label=f"{tpl['title']} reported by gateway", kind="info"))
        incident.timeline.append(IncidentTimeline(at=now, label=f"Fault confirmed after {detect_sec} s · {component} LED turned red", kind="fault"))
        db.add(incident)
        await db.flush()

    alert = Alert(
        room_id=room.id,
        incident_id=incident.id,
        source="system",
        title=tpl["title"],
        detail=tpl["detail"].format(room=room.id),
        severity=tpl["severity"],
        status="active",
        opened_at=now,
        notes="",
        leds_snapshot=room.state.leds(),
        suggested_fix=tpl["fix"].format(room=room.id),
    )
    db.add(alert)
    await db.flush()
    return alert


async def _close_fault(db: AsyncSession, room: Room, component: str, now: datetime, source: str, actor_name: str | None) -> None:
    fault_type = FAULT_TYPE_BY_COMPONENT[component]
    db.add(RoomEvent(room_id=room.id, at=now, kind="recovery", title=RECOVERY_EVENT_TITLES[component]))
    incidents = (
        await db.execute(
            select(Incident).where(
                Incident.room_id == room.id, Incident.fault_type == fault_type, Incident.resolved_at.is_(None)
            )
        )
    ).unique().scalars().all()
    for inc in incidents:
        inc.resolved_at = now
        inc.resolution = "manual" if source == "manual" else "auto"
        label = f"Marked resolved by {actor_name}" if source == "manual" else "Recovered automatically · check passed"
        inc.timeline.append(IncidentTimeline(incident_id=inc.id, at=now, label=label, kind="ok"))
        alerts = (await db.execute(select(Alert).where(Alert.incident_id == inc.id, Alert.status != "resolved"))).unique().scalars().all()
        for alert in alerts:
            alert.status = "resolved"
            alert.resolved_at = now


async def publish_room(room: Room, new_alerts: list[Alert] | None = None) -> None:
    """Broadcast after commit."""
    await hub.broadcast("room.updated", room_out(room))
    for alert in new_alerts or []:
        await hub.broadcast("alert.created", alert_out(alert))


async def notify_alerts(db: AsyncSession, room: Room, alerts: list[Alert]) -> None:
    if not alerts:
        return
    cfg = await get_system_settings(db)
    if not cfg.email_enabled or not cfg.email_recipients:
        return
    for a in alerts:
        send_email_background(
            cfg.email_recipients,
            f"[ProjoLink] {a.severity.upper()} · {room.id} · {a.title}",
            f"{a.detail}\n\nSuggested fix: {a.suggested_fix}\n\nRoom: {room.name} ({room.building.name if room.building else room.building_id})",
        )


# ---------------------------------------------------------------------------
# MQTT message handlers
# ---------------------------------------------------------------------------

def _parse_ts(value) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


# Heartbeat-only messages change nothing visible, so write them at most every 20 s per room
# (the watchdog timeout is 90 s). Any other message type is always processed.
HEARTBEAT_WRITE_EVERY_SEC = 20
_last_hb_write: dict[str, float] = {}
_gateway_ok: dict[str, bool] = {}


def remember_gateway(room_id: str, ok: bool) -> None:
    _gateway_ok[room_id] = ok


async def handle_room_message(db: AsyncSession, room_id: str, kind: str, payload: dict) -> None:
    mono = time.monotonic()
    if kind == "heartbeat" and _gateway_ok.get(room_id) and mono - _last_hb_write.get(room_id, 0) < HEARTBEAT_WRITE_EVERY_SEC:
        return
    _last_hb_write[room_id] = mono

    room = await get_room_with_state(db, room_id)
    if room is None:
        log.info("Message for unknown room %s ignored (claim the gateway first)", room_id)
        return
    st = room.state
    now = utcnow()
    changes: dict[str, str] = {}
    fault_started_at = _parse_ts(payload.get("since"))

    # Any message proves the gateway is alive.
    st.last_heartbeat_at = now
    if st.gateway_led == "fault":
        changes["gateway"] = "ok"

    if kind == "heartbeat":
        st.wifi_signal_dbm = payload.get("rssi", st.wifi_signal_dbm)
        st.wifi_channel = payload.get("ch", st.wifi_channel)
        st.latency_ms = payload.get("latency_ms", st.latency_ms)
        if room.gateway is not None:
            gw: Gateway = room.gateway
            gw.last_seen_at = now
            if payload.get("ver") and payload["ver"] != gw.firmware_version:
                gw.firmware_version = payload["ver"]
                gw.firmware_updated_at = now
            gw.ip = payload.get("ip", gw.ip)

    elif kind == "status":
        for key, comp in (("inet", "internet"), ("proj", "projector")):
            if payload.get(key) in ("ok", "fault"):
                changes[comp] = payload[key]
        if payload.get("sess") in ("active", "idle"):
            changes["session"] = payload["sess"]
        if payload.get("wifi") in ("ok", "interference"):
            changes["wifi"] = payload["wifi"]

    elif kind == "net":
        ok = payload.get("dns", "ok") == "ok" and payload.get("loss", 0) < 100
        st.internet_ok = ok
        st.internet_latency_ms = payload.get("latency_ms")
        st.internet_error = None if ok else ("DNS timeout" if payload.get("dns") == "timeout" else f"Packet loss {payload.get('loss')}%")
        changes["internet"] = "ok" if ok else "fault"

    elif kind == "projector":
        ok = payload.get("pjlink") == "ok"
        if ok:
            st.projector_detail = f"PJLink OK · power {payload.get('power', '?')} · input {payload.get('input', '?')}"
        else:
            st.projector_detail = "No reply on PJLink (port 4352)"
        changes["projector"] = "ok" if ok else "fault"

    elif kind == "session":
        changes["session"] = "active" if payload.get("active") else "idle"

    st.last_payload = {**(st.last_payload or {}), kind: payload}
    # Gateways report "img_s": seconds from the teacher connecting to the first usable image.
    img = payload.get("img_s") if kind in ("status", "session") else None
    image_ready_sec = int(img) if isinstance(img, (int, float)) and img >= 0 else None
    alerts = await apply_changes(db, room, changes, fault_started_at=fault_started_at, at=now,
                                 image_ready_sec=image_ready_sec)
    await db.commit()
    remember_gateway(room_id, st.gateway_led == "ok")
    await notify_alerts(db, room, alerts)
    if changes or alerts:
        await publish_room(room, alerts)


async def handle_announce(db: AsyncSession, payload: dict) -> None:
    """Unclaimed gateway announcing itself (install wizard, step 1)."""
    mac = str(payload.get("mac", "")).lower()
    if not mac:
        return
    gw = (await db.execute(select(Gateway).where(Gateway.mac == mac))).scalar_one_or_none()
    now = utcnow()
    if gw is None:
        gw = Gateway(mac=mac, status="discovered", first_seen_at=now)
        db.add(gw)
    gw.last_seen_at = now
    gw.firmware_version = payload.get("ver", gw.firmware_version)
    gw.ip = payload.get("ip", gw.ip)
    await db.commit()
    if gw.status == "discovered":
        await hub.broadcast("gateway.discovered", {"mac": gw.mac, "ip": gw.ip, "firmwareVersion": gw.firmware_version})