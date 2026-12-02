"""Alerts, incidents (history), commands, overview, statistics, audit log."""

from datetime import datetime

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response

from app.api.providers import provide
from app.core.deps import require
from app.models import User
from app.schemas.monitoring import (
    AlertOut, AlertUpdate, AuditOut, CommandIn, CommandOut, IncidentOut, OverviewOut, StatsOut,
)
from app.services.alerts import AlertService
from app.services.audit import AuditService
from app.services.commands import CommandService
from app.services.incidents import IncidentFilter, IncidentService
from app.services.overview import OverviewService
from app.services.serializers import audit_out
from app.services.stats import StatsService

router = APIRouter(tags=["monitoring"])
viewer = require("viewDashboard")


def _csv(body: str, filename: str) -> Response:
    return Response(body, media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})


# ---- Overview ------------------------------------------------------------------

@router.get("/overview", response_model=OverviewOut)
async def overview(_: User = Depends(viewer), svc: OverviewService = Depends(provide(OverviewService))):
    return await svc.summary()


# ---- Alerts ----------------------------------------------------------------------

Alerts = Depends(provide(AlertService))


@router.get("/alerts", response_model=list[AlertOut])
async def list_alerts(status: str | None = None, room: str | None = None, limit: int = 200,
                      _: User = Depends(viewer), svc: AlertService = Alerts):
    return await svc.list(status, room, limit)


@router.post("/alerts/{alert_id}/acknowledge", response_model=AlertOut)
async def acknowledge(alert_id: int, me: User = Depends(require("acknowledgeAlerts")), svc: AlertService = Alerts):
    return await svc.acknowledge(me, alert_id)


@router.post("/alerts/{alert_id}/resolve", response_model=AlertOut)
async def resolve_alert(alert_id: int, me: User = Depends(require("acknowledgeAlerts")), svc: AlertService = Alerts):
    return await svc.resolve(me, alert_id)


@router.patch("/alerts/{alert_id}", response_model=AlertOut)
async def update_alert(alert_id: int, body: AlertUpdate, me: User = Depends(require("acknowledgeAlerts")),
                       svc: AlertService = Alerts):
    return await svc.update(me, alert_id, body)


# ---- Incidents (History) -----------------------------------------------------------

Incidents = Depends(provide(IncidentService))


def incident_filter(room: str | None = None, fault_type: str | None = Query(None, alias="faultType"),
                    period: str | None = None, duration: str | None = None,
                    date_from: datetime | None = Query(None, alias="from"),
                    date_to: datetime | None = Query(None, alias="to")) -> IncidentFilter:
    return IncidentFilter(room, fault_type, period, duration, date_from, date_to)


@router.get("/incidents", response_model=list[IncidentOut])
async def incidents(f: IncidentFilter = Depends(incident_filter), limit: int = 200, offset: int = 0,
                    _: User = Depends(viewer), svc: IncidentService = Incidents):
    return await svc.search(f, limit=min(limit, 1000), offset=offset)


@router.get("/incidents/export.csv")
async def export_incidents(f: IncidentFilter = Depends(incident_filter), me: User = Depends(require("exportData")),
                           svc: IncidentService = Incidents):
    return _csv(await svc.export_csv(me, f), "projolink-incident-history.csv")


@router.get("/incidents/{incident_id}", response_model=IncidentOut)
async def incident_detail(incident_id: int, _: User = Depends(viewer), svc: IncidentService = Incidents):
    return await svc.get(incident_id)


# ---- Commands -------------------------------------------------------------------------

Commands = Depends(provide(CommandService))


@router.post("/commands", response_model=CommandOut, status_code=201)
async def send_command(body: CommandIn, me: User = Depends(require("viewDashboard")), svc: CommandService = Commands):
    # Permission + scope + live-session checks happen inside, so blocked attempts get audited.
    return await svc.dispatch(me, body.rooms, body.action, body.override_reason)


@router.get("/commands", response_model=list[CommandOut])
async def list_commands(room: str | None = None, limit: int = 100, _: User = Depends(viewer),
                        svc: CommandService = Commands):
    return await svc.list(room, limit)


# ---- Statistics ------------------------------------------------------------------------

Stats = Depends(provide(StatsService))


@router.get("/stats", response_model=StatsOut)
async def stats(range: str = "7d", building: str | None = None, offset: int = Query(0, ge=0, le=12),
                _: User = Depends(viewer), svc: StatsService = Stats):
    """offset=1 returns the previous period (used for the trend badges)."""
    return await svc.compute(range, building, offset)


@router.get("/stats/export.csv")
async def export_stats(range: str = "7d", building: str | None = None, me: User = Depends(require("exportData")),
                       svc: StatsService = Stats):
    return _csv(await svc.export_csv(me, range, building), f"projolink-report-{range}.csv")


# ---- Audit log ---------------------------------------------------------------------------

@router.get("/audit", response_model=list[AuditOut])
async def audit_log(who: str | None = None, overrides_only: bool = Query(False, alias="overridesOnly"),
                    result: str | None = None, limit: int = 200, offset: int = 0,
                    _: User = Depends(require("manageAccounts")), svc: AuditService = Depends(provide(AuditService))):
    return [audit_out(r) for r in await svc.search(who, overrides_only, result, limit, offset)]
