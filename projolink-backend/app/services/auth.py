"""Sign-in, sessions, password reset and 48 h invitations."""

from datetime import timedelta

from fastapi import Request, Response

from app.core.config import settings
from app.core.errors import BadRequest, Gone, TooManyRequests, Unauthorized, Unprocessable
from app.core.security import hash_password, hash_token, new_token, password_problems, utcnow, verify_password
from app.models import User, UserSession, UserToken
from app.repositories import SessionRepository, TokenRepository, UserRepository
from app.schemas.auth import InvitationInfo
from app.schemas.common import Message
from app.schemas.users import UserOut
from app.services.audit import audit
from app.services.base import Service
from app.services.email import send_email_background
from app.services.serializers import user_out

INVALID = "Invalid credentials. Check your staff password and try again."


def invite_url(raw: str) -> str:
    return f"{settings.FRONTEND_URL}/invite/{raw}"


def reset_url(raw: str) -> str:
    return f"{settings.FRONTEND_URL}/reset-password/{raw}"


def check_password_rules(pw: str) -> None:
    problems = password_problems(pw)
    if problems:
        raise Unprocessable(" ".join(problems))


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(settings.SESSION_COOKIE_NAME, path="/")


class AuthService(Service):
    def __init__(self, db):
        super().__init__(db)
        self.users = UserRepository(db)
        self.sessions = SessionRepository(db)
        self.tokens = TokenRepository(db)

    # ---- building blocks also used by the account service --------------------------------------
    async def create_session(self, user: User, request: Request, response: Response) -> UserSession:
        raw = new_token()
        now = utcnow()
        sess = self.sessions.add(UserSession(
            user_id=user.id,
            token_hash=hash_token(raw),
            ip=request.client.host if request.client else None,
            user_agent=(request.headers.get("user-agent") or "")[:300],
            created_at=now,
            last_seen_at=now,
            expires_at=now + timedelta(hours=settings.SESSION_MAX_HOURS),
        ))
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

    async def revoke_all_sessions(self, user_id: int) -> None:
        await self.sessions.revoke_all(user_id, utcnow())

    async def issue_token(self, user: User, kind: str) -> str:
        """Invalidate older unused tokens of the same kind and return a fresh raw token."""
        now = utcnow()
        await self.tokens.invalidate_unused(user.id, kind, now)
        ttl = timedelta(hours=settings.INVITE_TTL_HOURS) if kind == "invite" else timedelta(minutes=settings.RESET_TTL_MINUTES)
        raw = new_token()
        self.tokens.add(UserToken(user_id=user.id, kind=kind, token_hash=hash_token(raw), expires_at=now + ttl, created_at=now))
        return raw

    async def find_token(self, raw: str, kind: str) -> UserToken | None:
        return await self.tokens.by_hash(hash_token(raw), kind)

    # ---- use cases ---------------------------------------------------------------------------------
    async def login(self, email: str, password: str, request: Request, response: Response) -> UserOut:
        user = await self.users.by_email(email)
        now = utcnow()

        if user is None:
            raise Unauthorized(INVALID)
        if user.locked_until and user.locked_until > now:
            raise TooManyRequests("Too many attempts. Try again in a few minutes.")
        if user.status != "active" or not verify_password(password, user.password_hash):
            user.failed_login_count += 1
            if user.failed_login_count >= settings.LOGIN_MAX_ATTEMPTS:
                user.locked_until = now + timedelta(minutes=settings.LOGIN_LOCK_MINUTES)
                user.failed_login_count = 0
            audit(self.db, user, "Failed sign-in attempt", result="Failed")
            await self.db.commit()
            raise Unauthorized(INVALID)

        user.failed_login_count = 0
        user.locked_until = None
        user.last_login_at = now
        await self.create_session(user, request, response)
        audit(self.db, user, "Signed in to ProjoLink console")
        await self.db.commit()
        return user_out(user, current_user_id=user.id)

    async def logout(self, session_id: int, response: Response) -> Message:
        db_sess = await self.sessions.get(session_id)
        if db_sess:
            db_sess.revoked_at = utcnow()
        await self.db.commit()
        clear_session_cookie(response)
        return Message(detail="Signed out.")

    async def update_preferences(self, user: User, language: str | None, theme: str | None) -> UserOut:
        db_user = await self.db.merge(user)
        if language:
            db_user.language = language
        if theme:
            db_user.theme = theme
        await self.db.commit()
        return user_out(db_user, current_user_id=db_user.id)

    async def change_password(self, session: UserSession, current: str, new: str) -> Message:
        user = await self.db.merge(session.user)
        if not verify_password(current, user.password_hash):
            raise BadRequest("Current password is incorrect.")
        check_password_rules(new)
        user.password_hash = hash_password(new)
        user.must_change_password = False
        audit(self.db, user, "Changed own password")
        await self.db.commit()
        return Message(detail="Password updated.")

    async def forgot_password(self, email: str) -> Message:
        user = await self.users.by_email(email)
        if user and user.status == "active":
            raw = await self.issue_token(user, "password_reset")
            audit(self.db, user, "Requested password reset link")
            await self.db.commit()
            send_email_background([user.email], "ProjoLink password reset",
                                  f"Hello {user.first_name},\n\nReset your password within {settings.RESET_TTL_MINUTES} minutes:\n{reset_url(raw)}\n")
        # Same answer whether or not the e-mail exists.
        return Message(detail="If this address belongs to a staff account, a reset link is on its way.")

    async def reset_password(self, token: str, new: str) -> Message:
        tok = await self.find_token(token, "password_reset")
        if tok is None or tok.used_at or tok.expires_at <= utcnow():
            raise BadRequest("This reset link is invalid or has expired.")
        check_password_rules(new)
        tok.used_at = utcnow()
        tok.user.password_hash = hash_password(new)
        tok.user.must_change_password = False
        await self.revoke_all_sessions(tok.user_id)
        audit(self.db, tok.user, "Reset password via e-mail link")
        await self.db.commit()
        return Message(detail="Password updated. You can sign in now.")

    async def invitation_info(self, token: str) -> InvitationInfo:
        tok = await self.find_token(token, "invite")
        if tok is None or tok.used_at or tok.user.status != "invited":
            return InvitationInfo(valid=False, expired=False)
        expired = tok.expires_at <= utcnow()
        return InvitationInfo(valid=not expired, expired=expired, first_name=tok.user.first_name, email=tok.user.email)

    async def accept_invitation(self, token: str, password: str, language: str, theme: str,
                                request: Request, response: Response) -> UserOut:
        tok = await self.find_token(token, "invite")
        if tok is None or tok.used_at or tok.user.status != "invited":
            raise BadRequest("This invitation link is not valid.")
        if tok.expires_at <= utcnow():
            raise Gone("This invitation expired. Ask for a new 48 h link.")
        check_password_rules(password)
        user = tok.user
        tok.used_at = utcnow()
        user.password_hash = hash_password(password)
        user.status = "active"
        user.language = language
        user.theme = theme
        user.last_login_at = utcnow()
        await self.create_session(user, request, response)
        audit(self.db, user, "Activated invited account via 48 h link")
        await self.db.commit()
        return user_out(user, current_user_id=user.id)

    async def request_new_invitation(self, token: str) -> Message:
        tok = await self.find_token(token, "invite")
        if tok and tok.user.status == "invited":
            audit(self.db, tok.user, "Requested new 48 h invitation link")
            await self.db.commit()
        return Message(detail="Your administrator has been told. You will receive a new link by e-mail.")
