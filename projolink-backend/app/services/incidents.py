"""Incident history (History page) and its CSV export."""

from __future__ import annotations

import csv
import io
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from app.core.config import settings
from app.core.errors import NotFound
from app.core.security import utcnow
from app.models import User
from app.repositories import IncidentRepository
from app.schemas.monitoring import IncidentOut
from app.services.audit import audit
from app.services.base import Service
from app.services.serializers import incident_out

TZ = ZoneInfo(settings.APP_TIMEZONE)


class IncidentFilter:
    """The History page filters, turned into repository arguments."""

    def __init__(self, room: str | None = None, fault_type: str | None = None, period: str | None = None,
                 duration: str | None = None, date_from: datetime | None = None, date_to: datetime | None = None):
        self.room, self.fault_type, self.period, self.duration = room, fault_type, period, duration
        self.date_from, self.date_to = date_from, date_to

    def since(self) -> datetime | None:
        now_local = utcnow().astimezone(TZ)
        if self.period == "today":
            return now_local.replace(hour=0, minute=0, second=0, microsecond=0)
        if self.period == "7d":
            return now_local - timedelta(days=7)
        return None

    def keep(self, items: list[IncidentOut]) -> list[IncidentOut]:
        if self.duration == "short":
            return [i for i in items if i.duration_min <= 5]
        if self.duration == "long":
            return [i for i in items if i.duration_min > 5]
        return items


class IncidentService(Service):
    def __init__(self, db):
        super().__init__(db)
        self.incidents = IncidentRepository(db)

    async def search(self, f: IncidentFilter, limit: int | None = None, offset: int = 0) -> list[IncidentOut]:
        rows = await self.incidents.search(room=f.room, fault_type=f.fault_type, since=f.since(),
                                           date_from=f.date_from, date_to=f.date_to, limit=limit, offset=offset)
        return f.keep([incident_out(i) for i in rows])

    async def get(self, incident_id: int) -> IncidentOut:
        inc = await self.incidents.by_id(incident_id)
        if inc is None:
            raise NotFound("Incident not found.")
        return incident_out(inc)

    async def export_csv(self, me: User, f: IncidentFilter) -> str:
        items = await self.search(f)
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["Incident", "Room", "Fault type", "Started", "Detected after (s)", "Duration (min)", "Resolved by"])
        for i in items:
            w.writerow([i.code, i.room_id, i.fault_label, i.started_at.astimezone(TZ).strftime("%Y-%m-%d %H:%M"),
                        i.detected_after_sec, i.duration_min, i.resolved_by])
        audit(self.db, me, f"Exported incident history CSV ({len(items)} rows)", "ALL")
        await self.db.commit()
        return buf.getvalue()
