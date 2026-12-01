"""Alerts, incidents (history), commands, overview, statistics, audit log."""

import csv
import io
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.deps import require
from app.core.security import utcnow
from app.db.session import get_db
from app.models import Alert, AuditLog, Command, Incident, IncidentTimeline, Room, User
from app.mqtt.bridge import bridge
from app.realtime.hub import hub
from app.schemas.monitoring import (
    AlertOut, AlertUpdate, AuditOut, CommandIn, CommandOut, FixFirstItem, IncidentOut, OverviewOut, StatsOut,
)
from app.schemas.common import Leds
from app.services import commands as command_service
from app.services.audit import audit
from app.services.rooms import list_rooms
from app.services.serializers import alert_out, audit_out, command_out, incident_out
from app.services.stats import compute_stats

router = APIRouter(tags=["monitoring"])
viewer = require("viewDashboard")
TZ = ZoneInfo(settings.APP_TIMEZONE)


# ---- Overview ------------------------------------------------------------------

@router.get("/overview", response_model=OverviewOut)
async def overview(_: User = Depends(viewer), db: AsyncSession = Depends(get_db)):
    rooms = await list_rooms(db)
    states = [(r, r.state) for r in rooms]
    faulted = [(r, s) for r, s in states if s and "fault" in (s.gateway_led, s.internet_led, s.projector_led)]
    faulted.sort(key=lambda rs: rs[1].fault_since or utcnow())
    week_ago = utcnow() - timedelta(days=7)
    resolved = (await db.execute(select(Incident).where(Incident.resolved_at.is_not(None), Incident.started_at >= week_ago))).unique().scalars().all()
    avg = round(sum((i.resolved_at - i.started_at).total_seconds() for i in resolved) / 60 / len(resolved), 1) if resolved else None
    active_alerts = len((await db.execute(select(Alert.id).where(Alert.status == "active"))).all())
    return OverviewOut(
        rooms_total=len(rooms),
        rooms_online=sum(1 for _, s in states if s and s.last_heartbeat_at and s.gateway_led == "ok"),
        rooms_awaiting_gateway=sum(1 for _, s in states if not s or s.last_heartbeat_at is None),
        rooms_with_faults=len(faulted),
        sessions_live=sum(1 for _, s in states if s and s.session_led == "active"),
        active_alerts=active_alerts,
        avg_recovery_min=avg,
        fix_first=[FixFirstItem(room_id=r.id, room_name=r.name, building_name=r.building.name,
                                leds=Leds(**s.leds()), fault_since=s.fault_since, headline=s.diagnosis_headline)
                   for r, s in faulted],
        broker_online=bridge.connected,
    )


# ---- Alerts ----------------------------------------------------------------------

async def _get_alert(db: AsyncSession, alert_id: int) -> Alert:
    alert = (await db.execute(select(Alert).where(Alert.id == alert_id))).unique().scalar_one_or_none()
    if alert is None:
        raise HTTPException(404, "Alert not found.")
    return alert


@router.get("/alerts", response_model=list[AlertOut])
async def list_alerts(status: str | None = None, room: str | None = None, limit: int = 200,
                      _: User = Depends(viewer), db: AsyncSession = Depends(get_db)):
    q = select(Alert).order_by(Alert.opened_at.desc()).limit(min(limit, 500))
    if status:
        q = q.where(Alert.status.in_(status.split(",")))
    if room:
        q = q.where(Alert.room_id == room.upper())
    return [alert_out(a) for a in (await db.execute(q)).unique().scalars().all()]


@router.post("/alerts/{alert_id}/acknowledge", response_model=AlertOut)
async def acknowledge(alert_id: int, me: User = Depends(require("acknowledgeAlerts")), db: AsyncSession = Depends(get_db)):
    alert = await _get_alert(db, alert_id)
    if alert.status != "active":
        raise HTTPException(409, f"Alert is already {alert.status}.")
    alert.status, alert.acknowledged_at, alert.assigned_to_user_id = "acknowledged", utcnow(), me.id
    alert.assigned_to = me
    if alert.incident_id:
        db.add(IncidentTimeline(incident_id=alert.incident_id, at=utcnow(), label=f"Taken by {me.name}", kind="info"))
    audit(db, me, f"Acknowledge alert ALT-{alert.id}", alert.room_id)
    await db.commit()
    out = alert_out(alert)
    await hub.broadcast("alert.updated", out)
    return out


@router.post("/alerts/{alert_id}/resolve", response_model=AlertOut)
async def resolve_alert(alert_id: int, me: User = Depends(require("acknowledgeAlerts")), db: AsyncSession = Depends(get_db)):
    alert = await _get_alert(db, alert_id)
    now = utcnow()
    alert.status, alert.resolved_at, alert.resolved_by_user_id = "resolved", now, me.id
    if not alert.assigned_to_user_id:
        alert.assigned_to_user_id, alert.assigned_to = me.id, me
    if alert.incident_id:
        inc = (await db.execute(select(Incident).where(Incident.id == alert.incident_id))).unique().scalar_one()
        if inc.resolved_at is None:
            inc.resolved_at, inc.resolution, inc.resolved_by_user_id = now, "manual", me.id
            inc.timeline.append(IncidentTimeline(incident_id=inc.id, at=now, label=f"Marked resolved by {me.name}", kind="ok"))
    audit(db, me, f"Resolved alert ALT-{alert.id}", alert.room_id)
    await db.commit()
    out = alert_out(alert)
    await hub.broadcast("alert.updated", out)
    return out


@router.patch("/alerts/{alert_id}", response_model=AlertOut)
async def update_alert(alert_id: int, body: AlertUpdate, me: User = Depends(require("acknowledgeAlerts")),
                       db: AsyncSession = Depends(get_db)):
    alert = await _get_alert(db, alert_id)
    if body.notes is not None:
        alert.notes = body.notes
    if body.assigned_to_user_id is not None:
        alert.assigned_to_user_id = body.assigned_to_user_id
        alert.assigned_to = await db.get(User, body.assigned_to_user_id)
    audit(db, me, f"Updated notes on ALT-{alert.id}", alert.room_id)
    await db.commit()
    out = alert_out(alert)
    await hub.broadcast("alert.updated", out)
    return out


# ---- Incidents (History) -----------------------------------------------------------

def _incident_query(room: str | None, fault_type: str | None, period: str | None,
                    date_from: datetime | None, date_to: datetime | None):
    q = select(Incident).order_by(Incident.started_at.desc())
    if room and room.upper() != "ALL":
        q = q.where(Incident.room_id == room.upper())
    if fault_type and fault_type.upper() != "ALL":
        q = q.where(Incident.fault_type == fault_type)
    now_local = utcnow().astimezone(TZ)
    if period == "today":
        q = q.where(Incident.started_at >= now_local.replace(hour=0, minute=0, second=0, microsecond=0))
    elif period == "7d":
        q = q.where(Incident.started_at >= now_local - timedelta(days=7))
    if date_from:
        q = q.where(Incident.started_at >= date_from)
    if date_to:
        q = q.where(Incident.started_at <= date_to)
    return q


def _duration_filter(items: list[IncidentOut], duration: str | None) -> list[IncidentOut]:
    if duration == "short":
        return [i for i in items if i.duration_min <= 5]
    if duration == "long":
        return [i for i in items if i.duration_min > 5]
    return items


@router.get("/incidents", response_model=list[IncidentOut])
async def incidents(room: str | None = None, fault_type: str | None = Query(None, alias="faultType"),
                    period: str | None = None, duration: str | None = None,
                    date_from: datetime | None = Query(None, alias="from"), date_to: datetime | None = Query(None, alias="to"),
                    limit: int = 200, offset: int = 0, _: User = Depends(viewer), db: AsyncSession = Depends(get_db)):
    q = _incident_query(room, fault_type, period, date_from, date_to).limit(min(limit, 1000)).offset(offset)
    items = [incident_out(i) for i in (await db.execute(q)).unique().scalars().all()]
    return _duration_filter(items, duration)


@router.get("/incidents/export.csv")
async def export_incidents(room: str | None = None, fault_type: str | None = Query(None, alias="faultType"),
                           period: str | None = None, duration: str | None = None,
                           date_from: datetime | None = Query(None, alias="from"), date_to: datetime | None = Query(None, alias="to"),
                           me: User = Depends(require("exportData")), db: AsyncSession = Depends(get_db)):
    q = _incident_query(room, fault_type, period, date_from, date_to)
    items = _duration_filter([incident_out(i) for i in (await db.execute(q)).unique().scalars().all()], duration)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Incident", "Room", "Fault type", "Started", "Detected after (s)", "Duration (min)", "Resolved by"])
    for i in items:
        w.writerow([i.code, i.room_id, i.fault_label, i.started_at.astimezone(TZ).strftime("%Y-%m-%d %H:%M"),
                    i.detected_after_sec, i.duration_min, i.resolved_by])
    audit(db, me, f"Exported incident history CSV ({len(items)} rows)", "ALL")
    await db.commit()
    return Response(buf.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="projolink-incident-history.csv"'})


@router.get("/incidents/{incident_id}", response_model=IncidentOut)
async def incident_detail(incident_id: int, _: User = Depends(viewer), db: AsyncSession = Depends(get_db)):
    inc = (await db.execute(select(Incident).where(Incident.id == incident_id))).unique().scalar_one_or_none()
    if inc is None:
        raise HTTPException(404, "Incident not found.")
    return incident_out(inc)


# ---- Commands -------------------------------------------------------------------------

@router.post("/commands", response_model=CommandOut, status_code=201)
async def send_command(body: CommandIn, me: User = Depends(require("viewDashboard")), db: AsyncSession = Depends(get_db)):
    # Permission + scope + live-session checks happen inside, so blocked attempts get audited.
    return await command_service.dispatch(db, me, body.rooms, body.action, body.override_reason)


@router.get("/commands", response_model=list[CommandOut])
async def list_commands(room: str | None = None, limit: int = 100, _: User = Depends(viewer),
                        db: AsyncSession = Depends(get_db)):
    q = select(Command).order_by(Command.issued_at.desc()).limit(min(limit, 500))
    cmds = (await db.execute(q)).scalars().all()
    out = [command_out(c) for c in cmds]
    if room:
        out = [c for c in out if room.upper() in c.rooms]
    return out


# ---- Statistics ------------------------------------------------------------------------

@router.get("/stats", response_model=StatsOut)
async def stats(range: str = "7d", building: str | None = None, offset: int = Query(0, ge=0, le=12),
                _: User = Depends(viewer), db: AsyncSession = Depends(get_db)):
    """offset=1 returns the previous period (used for the trend badges)."""
    return await compute_stats(db, range, building, offset)


@router.get("/stats/export.csv")
async def export_stats(range: str = "7d", building: str | None = None, me: User = Depends(require("exportData")),
                       db: AsyncSession = Depends(get_db)):
    s = await compute_stats(db, range, building)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Period", "Uptime %", "Downtime %", "Incidents"])
    for p in s.series:
        w.writerow([p.label, p.uptime_pct, p.downtime_pct, p.incidents])
    w.writerow([])
    w.writerow(["Overall uptime %", s.uptime_pct])
    w.writerow(["MTTR (min)", s.mttr_min])
    w.writerow(["Avg detection (s)", s.avg_detect_sec])
    audit(db, me, f"Exported statistics report ({range}, {s.scope})", "ALL")
    await db.commit()
    return Response(buf.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="projolink-report-{range}.csv"'})


# ---- Audit log ---------------------------------------------------------------------------

@router.get("/audit", response_model=list[AuditOut])
async def audit_log(who: str | None = None, overrides_only: bool = Query(False, alias="overridesOnly"),
                    result: str | None = None, limit: int = 200, offset: int = 0,
                    _: User = Depends(require("manageAccounts")), db: AsyncSession = Depends(get_db)):
    q = select(AuditLog).order_by(AuditLog.at.desc()).limit(min(limit, 1000)).offset(offset)
    if who:
        q = q.where(AuditLog.actor_name.ilike(f"%{who}%"))
    if overrides_only:
        q = q.where(AuditLog.is_override.is_(True))
    if result:
        q = q.where(AuditLog.result == result)
    return [audit_out(r) for r in (await db.execute(q)).scalars().all()]