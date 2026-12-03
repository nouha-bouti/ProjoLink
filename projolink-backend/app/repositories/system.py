from __future__ import annotations

from sqlalchemy import select

from app.models import AuditLog, CompatibilityRun, Gateway, SystemSettings, TeacherReport
from app.repositories.base import Repository


class SettingsRepository(Repository[SystemSettings]):
    """The single system_settings row (id = 1)."""

    model = SystemSettings

    async def current(self) -> SystemSettings:
        row = await self.get(1)
        if row is None:
            row = SystemSettings(id=1, email_recipients=[])
            self.db.add(row)
            await self.db.flush()
        return row


class GatewayRepository(Repository[Gateway]):
    model = Gateway

    async def by_mac(self, mac: str) -> Gateway | None:
        return (await self.db.execute(select(Gateway).where(Gateway.mac == mac))).scalar_one_or_none()

    async def for_room(self, room_id: str) -> Gateway | None:
        return (await self.db.execute(select(Gateway).where(Gateway.room_id == room_id))).scalar_one_or_none()

    async def list(self, status: str | None) -> list[Gateway]:
        q = select(Gateway).order_by(Gateway.last_seen_at.desc().nulls_last())
        if status:
            q = q.where(Gateway.status == status)
        return await self._scalars(q)


class CompatibilityRunRepository(Repository[CompatibilityRun]):
    model = CompatibilityRun

    async def running_since_before(self, cutoff) -> list[CompatibilityRun]:
        return await self._scalars(select(CompatibilityRun).where(
            CompatibilityRun.status == "running", CompatibilityRun.started_at < cutoff))


class TeacherReportRepository(Repository[TeacherReport]):
    model = TeacherReport


class AuditRepository(Repository[AuditLog]):
    model = AuditLog

    async def search(self, who: str | None, overrides_only: bool, result: str | None,
                     limit: int, offset: int) -> list[AuditLog]:
        q = select(AuditLog).order_by(AuditLog.at.desc()).limit(limit).offset(offset)
        if who:
            q = q.where(AuditLog.actor_name.ilike(f"%{who}%"))
        if overrides_only:
            q = q.where(AuditLog.is_override.is_(True))
        if result:
            q = q.where(AuditLog.result == result)
        return await self._scalars(q)

    async def for_user(self, user_id: int, limit: int) -> list[AuditLog]:
        return await self._scalars(select(AuditLog).where(AuditLog.user_id == user_id)
                                   .order_by(AuditLog.at.desc()).limit(limit))
