"""Alert queue: acknowledge ("I take it"), resolve, notes and assignment."""

from __future__ import annotations

from app.core.errors import Conflict, NotFound
from app.core.security import utcnow
from app.models import Alert, IncidentTimeline, User
from app.realtime.hub import hub
from app.repositories import AlertRepository, IncidentRepository, UserRepository
from app.schemas.monitoring import AlertOut, AlertUpdate
from app.services.audit import audit
from app.services.base import Service
from app.services.serializers import alert_out


class AlertService(Service):
    def __init__(self, db):
        super().__init__(db)
        self.alerts = AlertRepository(db)

    async def get(self, alert_id: int) -> Alert:
        alert = await self.alerts.by_id(alert_id)
        if alert is None:
            raise NotFound("Alert not found.")
        return alert

    async def list(self, status: str | None, room: str | None, limit: int) -> list[AlertOut]:
        return [alert_out(a) for a in await self.alerts.search(status, room, min(limit, 500))]

    async def _saved(self, alert: Alert) -> AlertOut:
        await self.db.commit()
        out = alert_out(alert)
        await hub.broadcast("alert.updated", out)
        return out

    async def acknowledge(self, me: User, alert_id: int) -> AlertOut:
        alert = await self.get(alert_id)
        if alert.status != "active":
            raise Conflict(f"Alert is already {alert.status}.")
        alert.status, alert.acknowledged_at, alert.assigned_to_user_id = "acknowledged", utcnow(), me.id
        alert.assigned_to = me
        if alert.incident_id:
            self.db.add(IncidentTimeline(incident_id=alert.incident_id, at=utcnow(), label=f"Taken by {me.name}", kind="info"))
        audit(self.db, me, f"Acknowledge alert ALT-{alert.id}", alert.room_id)
        return await self._saved(alert)

    async def resolve(self, me: User, alert_id: int) -> AlertOut:
        alert = await self.get(alert_id)
        now = utcnow()
        alert.status, alert.resolved_at, alert.resolved_by_user_id = "resolved", now, me.id
        if not alert.assigned_to_user_id:
            alert.assigned_to_user_id, alert.assigned_to = me.id, me
        if alert.incident_id:
            inc = await IncidentRepository(self.db).by_id(alert.incident_id)
            if inc.resolved_at is None:
                inc.resolved_at, inc.resolution, inc.resolved_by_user_id = now, "manual", me.id
                inc.timeline.append(IncidentTimeline(incident_id=inc.id, at=now, label=f"Marked resolved by {me.name}", kind="ok"))
        audit(self.db, me, f"Resolved alert ALT-{alert.id}", alert.room_id)
        return await self._saved(alert)

    async def update(self, me: User, alert_id: int, body: AlertUpdate) -> AlertOut:
        alert = await self.get(alert_id)
        if body.notes is not None:
            alert.notes = body.notes
        if body.assigned_to_user_id is not None:
            alert.assigned_to_user_id = body.assigned_to_user_id
            alert.assigned_to = await UserRepository(self.db).get(body.assigned_to_user_id)
        audit(self.db, me, f"Updated notes on ALT-{alert.id}", alert.room_id)
        return await self._saved(alert)
