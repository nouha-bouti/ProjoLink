"""Turn ORM rows into API schemas, computing the derived fields the UI needs."""

from datetime import datetime

from sqlalchemy import inspect

from app.core.security import utcnow
from app.models import Alert, AuditLog, Command, Incident, Room, User
from app.schemas.common import Leds, MapPos
from app.schemas.monitoring import AlertOut, AuditOut, CommandOut, CommandTargetOut, IncidentOut, TimelineItem
from app.schemas.rooms import InternetTest, RoomOut
from app.schemas.users import RoomScope, UserOut

FAULT_LABELS = {
    "projector_not_answering": "Projector not answering",
    "internet_drop": "Internet drop",
    "gateway_offline": "Gateway offline",
    "wifi_interference": "Wi-Fi interference",
}

ACTION_LABELS = {
    "restart_service": "Restart service",
    "retest_internet": "Re-run Internet test",
    "retest_projector": "Re-test projector",
    "reboot_gateway": "Reboot gateway",
    "reconnect_mqtt": "Reconnect MQTT",
}


def _loaded(obj, attr: str):
    """Read a relationship only if it is already loaded (async sessions can't lazy-load)."""
    return None if attr in inspect(obj).unloaded else getattr(obj, attr)


def _minutes_since(ts: datetime | None, until: datetime | None = None) -> int | None:
    if ts is None:
        return None
    return max(0, int(((until or utcnow()) - ts).total_seconds() // 60))


def user_out(user: User, *, current_user_id: int | None = None, invite_expires_at=None, invite_sent_at=None) -> UserOut:
    role = _loaded(user, "role")
    return UserOut(
        id=user.id,
        code=f"USR-{user.id}",
        first_name=user.first_name,
        last_name=user.last_name,
        name=user.name,
        email=user.email,
        phone=user.phone,
        role_id=user.role_id,
        role=role.base_role if role else "Custom",
        role_name=role.name if role else "",
        custom_role_label=user.custom_role_label,
        status=user.status,
        invite_expired=bool(user.status == "invited" and invite_expires_at and invite_expires_at <= utcnow()),
        invite_sent_at=invite_sent_at,
        must_change_password=user.must_change_password,
        last_login_at=user.last_login_at,
        language=user.language,
        theme=user.theme,
        is_current_user=current_user_id == user.id,
        room_scope=RoomScope(
            all_rooms=user.all_rooms,
            buildings=[b.building_id for b in (_loaded(user, "scope_buildings") or [])],
            rooms=[r.room_id for r in (_loaded(user, "scope_rooms") or [])],
        ),
        permissions=user.permissions,
    )


def room_out(room: Room) -> RoomOut:
    st = _loaded(room, "state")
    gw = _loaded(room, "gateway")
    building = _loaded(room, "building")
    now = utcnow()
    leds = st.leds() if st else {"gateway": "ok", "internet": "ok", "projector": "ok", "session": "idle"}
    return RoomOut(
        id=room.id,
        name=room.name,
        building=room.building_id,
        building_name=building.name if building else room.building_id,
        floor=room.floor,
        leds=Leds(**leds),
        gateway_mac=gw.mac if gw else None,
        gateway_version=gw.firmware_version if gw else None,
        last_update=gw.firmware_updated_at if gw else None,
        last_heartbeat_at=st.last_heartbeat_at if st else None,
        last_heartbeat_sec=int((now - st.last_heartbeat_at).total_seconds()) if st and st.last_heartbeat_at else None,
        latency_ms=st.latency_ms if st else None,
        wifi_signal_dbm=st.wifi_signal_dbm if st else None,
        wifi_channel=st.wifi_channel if st else None,
        wifi_ssid=room.wifi_ssid,
        internet_test=InternetTest(
            ok=st.internet_ok if st else None,
            latency_ms=st.internet_latency_ms if st else None,
            error=st.internet_error if st else None,
        ),
        projector_reachable=st.projector_detail if st else None,
        projector_model=room.projector_model,
        connection_mode=room.connection_mode,
        pjlink_supported=room.pjlink_supported,
        diagnosis_headline=st.diagnosis_headline if st else None,
        diagnosis_next_step=st.diagnosis_next_step if st else None,
        fault_since=st.fault_since if st else None,
        fault_since_min=_minutes_since(st.fault_since) if st else None,
        map_pos=MapPos(x=room.map_x, y=room.map_y, w=room.map_w, h=room.map_h),
    )


def alert_out(alert: Alert) -> AlertOut:
    assigned = _loaded(alert, "assigned_to")
    return AlertOut(
        id=alert.id,
        code=f"ALT-{alert.id}",
        room_id=alert.room_id,
        incident_id=alert.incident_id,
        source=alert.source,
        title=alert.title,
        detail=alert.detail,
        severity=alert.severity,
        status=alert.status,
        opened_at=alert.opened_at,
        duration_minutes=_minutes_since(alert.opened_at, alert.resolved_at) or 0,
        assigned_to=assigned.name if assigned else None,
        assigned_to_user_id=alert.assigned_to_user_id,
        notes=alert.notes,
        leds_snapshot=Leds(**alert.leds_snapshot),
        suggested_fix=alert.suggested_fix,
    )


def incident_out(inc: Incident) -> IncidentOut:
    end = inc.resolved_at or utcnow()
    resolver = _loaded(inc, "resolved_by")
    if inc.resolved_at is None:
        resolved_by = "Open"
    elif inc.resolution == "auto":
        resolved_by = "Auto-recovered"
    else:
        resolved_by = resolver.name if resolver else "Technician"
    return IncidentOut(
        id=inc.id,
        code=f"INC-{inc.id}",
        room_id=inc.room_id,
        fault_type=inc.fault_type,
        fault_label=FAULT_LABELS.get(inc.fault_type, inc.fault_type),
        started_at=inc.started_at,
        detected_at=inc.detected_at,
        detected_after_sec=max(0, int((inc.detected_at - inc.started_at).total_seconds())),
        resolved_at=inc.resolved_at,
        # time from detection to recovery (Duration = detected after + recovered after)
        recovered_after_min=_minutes_since(inc.detected_at, inc.resolved_at) if inc.resolved_at else 0,
        duration_min=_minutes_since(inc.started_at, end) or 0,
        resolved_by=resolved_by,
        timeline=[TimelineItem(at=t.at, label=t.label, kind=t.kind) for t in (_loaded(inc, "timeline") or [])],
    )


def command_out(cmd: Command) -> CommandOut:
    targets = _loaded(cmd, "targets") or []
    statuses = {t.status for t in targets}
    if "failed" in statuses:
        agg = "failed"
    elif "sent" in statuses:
        agg = "sent"
    else:
        agg = "confirmed"
    details = [f"{t.room_id}: {t.detail}" for t in targets if t.detail]
    return CommandOut(
        id=cmd.id,
        code=f"CMD-{cmd.id}",
        rooms=[t.room_id for t in targets],
        action=cmd.action,
        action_label=ACTION_LABELS.get(cmd.action, cmd.action),
        issued_by=cmd.issued_by_name,
        issued_at=cmd.issued_at,
        status=agg,
        override_used=cmd.override_used,
        detail=" · ".join(details) if details else None,
        targets=[CommandTargetOut.model_validate(t) for t in targets],
    )


def audit_out(row: AuditLog) -> AuditOut:
    return AuditOut(
        id=row.id,
        code=f"AUD-{row.id}",
        who=row.actor_name,
        what=row.action,
        room_id=row.room_ref,
        when=row.at,
        result=row.result,
        is_override=row.is_override,
        reason=row.reason,
    )