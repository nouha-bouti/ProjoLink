from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import utcnow
from app.models import AuditLog, User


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
    entry = AuditLog(
        at=utcnow(),
        user_id=actor.id if actor else None,
        actor_name=actor_name or (actor.name if actor else "System"),
        action=action,
        room_ref=room_ref or "—",
        result=result,
        is_override=is_override,
        reason=reason,
        meta=meta or {},
    )
    db.add(entry)
    return entry
