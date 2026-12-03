from __future__ import annotations

from datetime import datetime

from sqlalchemy import Select, func, or_, select

from app.models import Alert, Command, CommandTarget, Incident, IncidentTimeline
from app.repositories.base import Repository


class IncidentRepository(Repository[Incident]):
    model = Incident

    async def by_id(self, incident_id: int) -> Incident | None:
        return await self._one(select(Incident).where(Incident.id == incident_id))

    async def open_for(self, room_id: str, fault_type: str) -> list[Incident]:
        return await self._list(select(Incident).where(
            Incident.room_id == room_id, Incident.fault_type == fault_type, Incident.resolved_at.is_(None)))

    async def open_one_for(self, room_id: str, fault_type: str) -> Incident | None:
        return await self._one(select(Incident).where(
            Incident.room_id == room_id, Incident.fault_type == fault_type, Incident.resolved_at.is_(None)))

    async def last_resolved_at(self, room_id: str, fault_type: str) -> datetime | None:
        return (await self.db.execute(select(func.max(Incident.resolved_at)).where(
            Incident.room_id == room_id, Incident.fault_type == fault_type))).scalar_one_or_none()

    async def resolved_since(self, since: datetime) -> list[Incident]:
        return await self._list(select(Incident).where(Incident.resolved_at.is_not(None), Incident.started_at >= since))

    async def overlapping(self, room_ids: list[str], start: datetime, end: datetime) -> list[Incident]:
        """Incidents of these rooms that were open at some point in [start, end)."""
        return await self._list(select(Incident).where(
            Incident.room_id.in_(room_ids),
            Incident.started_at < end,
            or_(Incident.resolved_at.is_(None), Incident.resolved_at >= start),
        ))

    async def search(self, *, room: str | None, fault_type: str | None, since: datetime | None,
                     date_from: datetime | None, date_to: datetime | None,
                     limit: int | None = None, offset: int = 0) -> list[Incident]:
        q: Select = select(Incident).order_by(Incident.started_at.desc())
        if room and room.upper() != "ALL":
            q = q.where(Incident.room_id == room.upper())
        if fault_type and fault_type.upper() != "ALL":
            q = q.where(Incident.fault_type == fault_type)
        if since is not None:
            q = q.where(Incident.started_at >= since)
        if date_from:
            q = q.where(Incident.started_at >= date_from)
        if date_to:
            q = q.where(Incident.started_at <= date_to)
        if limit is not None:
            q = q.limit(limit).offset(offset)
        return await self._list(q)

    def add_timeline(self, incident_id: int, at: datetime, label: str, kind: str) -> None:
        self.db.add(IncidentTimeline(incident_id=incident_id, at=at, label=label, kind=kind))


class AlertRepository(Repository[Alert]):
    model = Alert

    async def by_id(self, alert_id: int) -> Alert | None:
        return await self._one(select(Alert).where(Alert.id == alert_id))

    async def search(self, status: str | None, room: str | None, limit: int) -> list[Alert]:
        q = select(Alert).order_by(Alert.opened_at.desc()).limit(limit)
        if status:
            q = q.where(Alert.status.in_(status.split(",")))
        if room:
            q = q.where(Alert.room_id == room.upper())
        return await self._list(q)

    async def count_active(self) -> int:
        return len((await self.db.execute(select(Alert.id).where(Alert.status == "active"))).all())

    async def unresolved_for_room(self, room_id: str) -> list[Alert]:
        return await self._list(select(Alert).where(Alert.room_id == room_id, Alert.status != "resolved"))

    async def unresolved_for_incident(self, incident_id: int) -> list[Alert]:
        return await self._list(select(Alert).where(Alert.incident_id == incident_id, Alert.status != "resolved"))

    async def to_escalate(self, opened_before: datetime) -> list[Alert]:
        return await self._list(select(Alert).where(
            Alert.status == "active", Alert.escalated_at.is_(None), Alert.opened_at < opened_before))


class CommandRepository(Repository[Command]):
    model = Command

    async def recent(self, limit: int) -> list[Command]:
        return await self._scalars(select(Command).order_by(Command.issued_at.desc()).limit(limit))

    async def target(self, command_id: int, room_id: str) -> CommandTarget | None:
        return await self.db.get(CommandTarget, (command_id, room_id))

    async def unanswered_targets(self, issued_before: datetime) -> list[CommandTarget]:
        return await self._scalars(
            select(CommandTarget)
            .join(Command, Command.id == CommandTarget.command_id)
            .where(CommandTarget.status == "sent", Command.issued_at < issued_before)
        )
