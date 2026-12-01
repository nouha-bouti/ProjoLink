from datetime import timedelta

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import hash_token, utcnow
from app.db.session import get_db
from app.models import User, UserSession

# Paths a user with must_change_password may still call.
_PASSWORD_CHANGE_ALLOWED = ("/api/auth/",)


async def load_session(db: AsyncSession, raw_token: str | None) -> UserSession | None:
    """Return the live session for a cookie value, enforcing idle + absolute timeouts."""
    if not raw_token:
        return None
    now = utcnow()
    result = await db.execute(select(UserSession).where(UserSession.token_hash == hash_token(raw_token)))
    sess = result.scalar_one_or_none()
    if sess is None or sess.revoked_at is not None or sess.expires_at <= now:
        return None
    if sess.last_seen_at < now - timedelta(minutes=settings.SESSION_IDLE_MINUTES):
        sess.revoked_at = now
        await db.commit()
        return None
    if sess.user.status != "active":
        return None
    # Touch at most once a minute to avoid a write on every request.
    if now - sess.last_seen_at > timedelta(seconds=60):
        sess.last_seen_at = now
        await db.commit()
    return sess


async def get_current_session(request: Request, db: AsyncSession = Depends(get_db)) -> UserSession:
    sess = await load_session(db, request.cookies.get(settings.SESSION_COOKIE_NAME))
    if sess is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not signed in or session expired.")
    return sess


async def get_current_user(request: Request, sess: UserSession = Depends(get_current_session)) -> User:
    user = sess.user
    if user.must_change_password and not request.url.path.startswith(_PASSWORD_CHANGE_ALLOWED):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "password_change_required")
    return user


def require(permission: str):
    """Route dependency: `user: User = Depends(require("sendCommands"))`."""

    async def checker(user: User = Depends(get_current_user)) -> User:
        if not user.can(permission):
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"Missing permission: {permission}")
        return user

    return checker


def room_in_scope(user: User, room_id: str, building_id: str) -> bool:
    if user.all_rooms:
        return True
    if building_id in {b.building_id for b in user.scope_buildings}:
        return True
    return room_id in {r.room_id for r in user.scope_rooms}
