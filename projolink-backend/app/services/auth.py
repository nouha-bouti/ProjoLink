from datetime import timedelta

from fastapi import Request, Response
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import hash_token, new_token, utcnow
from app.models import User, UserSession, UserToken


async def create_session(db: AsyncSession, user: User, request: Request, response: Response) -> UserSession:
    raw = new_token()
    now = utcnow()
    sess = UserSession(
        user_id=user.id,
        token_hash=hash_token(raw),
        ip=request.client.host if request.client else None,
        user_agent=(request.headers.get("user-agent") or "")[:300],
        created_at=now,
        last_seen_at=now,
        expires_at=now + timedelta(hours=settings.SESSION_MAX_HOURS),
    )
    db.add(sess)
    response.set_cookie(
        settings.SESSION_COOKIE_NAME,
        raw,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite="lax",
        max_age=settings.SESSION_MAX_HOURS * 3600,
        path="/",
    )
    return sess


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(settings.SESSION_COOKIE_NAME, path="/")


async def revoke_all_sessions(db: AsyncSession, user_id: int) -> None:
    await db.execute(
        update(UserSession)
        .where(UserSession.user_id == user_id, UserSession.revoked_at.is_(None))
        .values(revoked_at=utcnow())
    )


async def issue_token(db: AsyncSession, user: User, kind: str) -> str:
    """Invalidate older unused tokens of the same kind and return a fresh raw token."""
    now = utcnow()
    await db.execute(
        update(UserToken)
        .where(UserToken.user_id == user.id, UserToken.kind == kind, UserToken.used_at.is_(None))
        .values(used_at=now)
    )
    ttl = timedelta(hours=settings.INVITE_TTL_HOURS) if kind == "invite" else timedelta(minutes=settings.RESET_TTL_MINUTES)
    raw = new_token()
    db.add(UserToken(user_id=user.id, kind=kind, token_hash=hash_token(raw), expires_at=now + ttl, created_at=now))
    return raw


async def find_token(db: AsyncSession, raw: str, kind: str) -> UserToken | None:
    row = (
        await db.execute(select(UserToken).where(UserToken.token_hash == hash_token(raw), UserToken.kind == kind))
    ).unique().scalar_one_or_none()
    return row


def invite_url(raw: str) -> str:
    return f"{settings.FRONTEND_URL}/invite/{raw}"


def reset_url(raw: str) -> str:
    return f"{settings.FRONTEND_URL}/reset-password/{raw}"
