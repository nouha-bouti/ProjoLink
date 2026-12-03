"""
The heart of ProjoLink: turns gateway MQTT messages into LED state, events, incidents and
alerts. Used by the MQTT bridge, the watchdog and the API.

    MQTT message ─► handler (Strategy, app/mqtt/handlers.py) ─► LED changes
                 ─► apply_changes() ─► FaultFactory (incident + alert) ─► commit
                 ─► notifications (Observer: live consoles + e-mail)
"""

import logging
import time
from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import utcnow
from app.domain.diagnosis import diagnose
from app.domain.faults import FAULT_EVENT_TITLES, FAULT_TYPE_BY_COMPONENT, RECOVERY_EVENT_TITLES, FaultFactory
from app.domain.leds import FAULT_COMPONENTS, FAULT_VALUES, LED_FIELDS
from app.models import Alert, IncidentTimeline, Room, RoomEvent, RoomStateChange
from app.mqtt.handlers import handler_for
from app.repositories import AlertRepository, IncidentRepository, RoomEventRepository, RoomRepository
from app.services.notifications import notify_alerts, publish_room

log = logging.getLogger("projolink.engine")

__all__ = ["FAULT_VALUES", "LED_FIELDS", "apply_changes", "get_room_with_state", "handle_room_message",
           "mark_gateway_offline", "notify_alerts", "publish_room", "remember_gateway"]


async def get_room_with_state(db: AsyncSession, room_id: str) -> Room | None:
    return await RoomRepository(db).with_state(room_id)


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
    events = RoomEventRepository(db)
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
            events.add(RoomEvent(room_id=room.id, at=now, kind="session", title=title,
                                 image_ready_sec=image_ready_sec if new_value == "active" else None))
            continue

        if new_value in FAULT_VALUES:
            new_alerts.append(await _open_fault(db, room, component, now, fault_started_at or now))
        else:
            await _close_fault(db, room, component, now, source, actor_name)

    # Fault-since = start of the oldest component still in fault.
    any_fault = any(getattr(st, LED_FIELDS[c]) in FAULT_VALUES for c in FAULT_COMPONENTS)
    if not any_fault:
        st.fault_since = None
    elif st.fault_since is None:
        st.fault_since = fault_started_at or now

    st.diagnosis_headline, st.diagnosis_next_step = diagnose(st.leds(), room.id, st.internet_error)
    st.updated_at = now
    return new_alerts


async def _open_fault(db: AsyncSession, room: Room, component: str, now: datetime, started_at: datetime) -> Alert:
    fault_type = FAULT_TYPE_BY_COMPONENT[component]
    incidents, alerts = IncidentRepository(db), AlertRepository(db)
    RoomEventRepository(db).add(RoomEvent(room_id=room.id, at=now, kind="fault", title=FAULT_EVENT_TITLES[component]))

    incident = await incidents.open_one_for(room.id, fault_type)
    if incident is None:
        # The gateway reports when IT first saw the fault ("since"). If someone marked the room fixed
        # and the same fault came back, the new incident starts when the previous one was closed,
        # not at the old "since" (otherwise every re-opened incident got the same start time and a
        # huge "detected after").
        last_resolved = await incidents.last_resolved_at(room.id, fault_type)
        if last_resolved is not None and started_at < last_resolved:
            started_at = last_resolved
        started_at = min(started_at, now)
        incident = incidents.add(FaultFactory.incident(room.id, component, started_at, now))
        await db.flush()

    alert = alerts.add(FaultFactory.system_alert(room, component, incident.id, now))
    await db.flush()
    return alert


async def _close_fault(db: AsyncSession, room: Room, component: str, now: datetime, source: str, actor_name: str | None) -> None:
    fault_type = FAULT_TYPE_BY_COMPONENT[component]
    RoomEventRepository(db).add(RoomEvent(room_id=room.id, at=now, kind="recovery", title=RECOVERY_EVENT_TITLES[component]))
    alerts = AlertRepository(db)
    for inc in await IncidentRepository(db).open_for(room.id, fault_type):
        inc.resolved_at = now
        inc.resolution = "manual" if source == "manual" else "auto"
        label = f"Marked resolved by {actor_name}" if source == "manual" else "Recovered automatically · check passed"
        inc.timeline.append(IncidentTimeline(incident_id=inc.id, at=now, label=label, kind="ok"))
        for alert in await alerts.unresolved_for_incident(inc.id):
            alert.status = "resolved"
            alert.resolved_at = now


async def mark_gateway_offline(db: AsyncSession, room: Room, *, source: str,
                               fault_started_at: datetime | None = None) -> None:
    """Gateway LED -> fault (MQTT 'offline' will, or the heartbeat watchdog), then notify."""
    alerts = await apply_changes(db, room, {"gateway": "fault"}, source=source, fault_started_at=fault_started_at)
    await db.commit()
    remember_gateway(room.id, ok=False)
    await notify_alerts(db, room, alerts)
    await publish_room(room, alerts)


# ---------------------------------------------------------------------------
# MQTT room messages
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

    handler = handler_for(kind)
    if handler is not None:
        changes.update(handler.apply(room, payload, now))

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
