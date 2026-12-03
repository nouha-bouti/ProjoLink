from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import utcnow
from app.models import AuditLog, User
from app.repositories import AuditRepository
from app.services.base import Service


def audit(
    db: AsyncSession,
    actor: User | None,
    action: str,
    room_ref: str = "—",
    result: str = "Success",
    *,
    is_override: bool = False,
    reason: str | None = None,
    meta: dict | None = None,
    actor_name: str | None = None,
) -> AuditLog:
    """Add an audit row to the current transaction. The caller commits."""
    return AuditRepository(db).add(AuditLog(
        at=utcnow(),
        user_id=actor.id if actor else None,
        actor_name=actor_name or (actor.name if actor else "System"),
        action=action,
        room_ref=room_ref or "—",
        result=result,
        is_override=is_override,
        reason=reason,
        meta=meta or {},
    ))


class AuditService(Service):
    """Manage → Audit log page."""

    async def search(self, who: str | None, overrides_only: bool, result: str | None,
                     limit: int, offset: int) -> list[AuditLog]:
        return await AuditRepository(self.db).search(who, overrides_only, result, min(limit, 1000), offset)
