from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.deps import get_current_session, get_current_user
from app.core.security import hash_password, password_problems, utcnow, verify_password
from app.db.session import get_db
from app.models import User, UserSession
from app.schemas.auth import (
    ChangePasswordIn, ForgotPasswordIn, InvitationAcceptIn, InvitationInfo, LoginIn, PreferencesIn, ResetPasswordIn,
)
from app.schemas.common import Message
from app.schemas.users import UserOut
from app.services.audit import audit
from app.services.auth import (
    clear_session_cookie, create_session, find_token, issue_token, reset_url, revoke_all_sessions,
)
from app.services.email import send_email_background
from app.services.serializers import user_out

router = APIRouter(prefix="/auth", tags=["auth"])
INVALID = "Invalid credentials. Check your staff password and try again."


def _check_password(pw: str) -> None:
    problems = password_problems(pw)
    if problems:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, " ".join(problems))


@router.post("/login", response_model=UserOut)
async def login(body: LoginIn, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    user = (
        await db.execute(select(User).where(func.lower(User.email) == body.email.lower()))
    ).unique().scalar_one_or_none()
    now = utcnow()

    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, INVALID)
    if user.locked_until and user.locked_until > now:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many attempts. Try again in a few minutes.")
    if user.status != "active" or not verify_password(body.password, user.password_hash):
        user.failed_login_count += 1
        if user.failed_login_count >= settings.LOGIN_MAX_ATTEMPTS:
            user.locked_until = now + timedelta(minutes=settings.LOGIN_LOCK_MINUTES)
            user.failed_login_count = 0
        audit(db, user, "Failed sign-in attempt", result="Failed")
        await db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, INVALID)

    user.failed_login_count = 0
    user.locked_until = None
    user.last_login_at = now
    await create_session(db, user, request, response)
    audit(db, user, "Signed in to ProjoLink console")
    await db.commit()
    return user_out(user, current_user_id=user.id)


@router.post("/logout", response_model=Message)
async def logout(response: Response, sess: UserSession = Depends(get_current_session), db: AsyncSession = Depends(get_db)):
    db_sess = await db.get(UserSession, sess.id)
    if db_sess:
        db_sess.revoked_at = utcnow()
    await db.commit()
    clear_session_cookie(response)
    return Message(detail="Signed out.")


@router.get("/me", response_model=UserOut)
async def me(user: User = Depends(get_current_user)):
    return user_out(user, current_user_id=user.id)


@router.patch("/me/preferences", response_model=UserOut)
async def update_preferences(body: PreferencesIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    db_user = await db.merge(user)
    if body.language:
        db_user.language = body.language
    if body.theme:
        db_user.theme = body.theme
    await db.commit()
    return user_out(db_user, current_user_id=db_user.id)


@router.post("/change-password", response_model=Message)
async def change_password(body: ChangePasswordIn, sess: UserSession = Depends(get_current_session), db: AsyncSession = Depends(get_db)):
    user = await db.merge(sess.user)
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Current password is incorrect.")
    _check_password(body.new_password)
    user.password_hash = hash_password(body.new_password)
    user.must_change_password = False
    audit(db, user, "Changed own password")
    await db.commit()
    return Message(detail="Password updated.")


@router.post("/forgot-password", response_model=Message)
async def forgot_password(body: ForgotPasswordIn, db: AsyncSession = Depends(get_db)):
    user = (
        await db.execute(select(User).where(func.lower(User.email) == body.email.lower()))
    ).unique().scalar_one_or_none()
    if user and user.status == "active":
        raw = await issue_token(db, user, "password_reset")
        audit(db, user, "Requested password reset link")
        await db.commit()
        send_email_background([user.email], "ProjoLink password reset",
                              f"Hello {user.first_name},\n\nReset your password within {settings.RESET_TTL_MINUTES} minutes:\n{reset_url(raw)}\n")
    # Same answer whether or not the e-mail exists.
    return Message(detail="If this address belongs to a staff account, a reset link is on its way.")


@router.post("/reset-password", response_model=Message)
async def reset_password(body: ResetPasswordIn, db: AsyncSession = Depends(get_db)):
    tok = await find_token(db, body.token, "password_reset")
    if tok is None or tok.used_at or tok.expires_at <= utcnow():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This reset link is invalid or has expired.")
    _check_password(body.new_password)
    tok.used_at = utcnow()
    tok.user.password_hash = hash_password(body.new_password)
    tok.user.must_change_password = False
    await revoke_all_sessions(db, tok.user_id)
    audit(db, tok.user, "Reset password via e-mail link")
    await db.commit()
    return Message(detail="Password updated. You can sign in now.")


# ---- Invitations (InvitationLoginView) ---------------------------------------

@router.get("/invitations/{token}", response_model=InvitationInfo)
async def invitation_info(token: str, db: AsyncSession = Depends(get_db)):
    tok = await find_token(db, token, "invite")
    if tok is None or tok.used_at or tok.user.status != "invited":
        return InvitationInfo(valid=False, expired=False)
    expired = tok.expires_at <= utcnow()
    return InvitationInfo(valid=not expired, expired=expired, first_name=tok.user.first_name, email=tok.user.email)


@router.post("/invitations/{token}/accept", response_model=UserOut)
async def accept_invitation(token: str, body: InvitationAcceptIn, request: Request, response: Response,
                            db: AsyncSession = Depends(get_db)):
    tok = await find_token(db, token, "invite")
    if tok is None or tok.used_at or tok.user.status != "invited":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This invitation link is not valid.")
    if tok.expires_at <= utcnow():
        raise HTTPException(status.HTTP_410_GONE, "This invitation expired. Ask for a new 48 h link.")
    _check_password(body.password)
    user = tok.user
    tok.used_at = utcnow()
    user.password_hash = hash_password(body.password)
    user.status = "active"
    user.language = body.language
    user.theme = body.theme
    user.last_login_at = utcnow()
    await create_session(db, user, request, response)
    audit(db, user, "Activated invited account via 48 h link")
    await db.commit()
    return user_out(user, current_user_id=user.id)


@router.post("/invitations/{token}/request-new", response_model=Message)
async def request_new_invitation(token: str, db: AsyncSession = Depends(get_db)):
    tok = await find_token(db, token, "invite")
    if tok and tok.user.status == "invited":
        audit(db, tok.user, "Requested new 48 h invitation link")
        await db.commit()
    return Message(detail="Your administrator has been told. You will receive a new link by e-mail.")
