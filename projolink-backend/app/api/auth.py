from fastapi import APIRouter, Depends, Request, Response

from app.api.providers import provide
from app.core.deps import get_current_session, get_current_user
from app.models import User, UserSession
from app.schemas.auth import (
    ChangePasswordIn, ForgotPasswordIn, InvitationAcceptIn, InvitationInfo, LoginIn, PreferencesIn, ResetPasswordIn,
)
from app.schemas.common import Message
from app.schemas.users import UserOut
from app.services.auth import AuthService
from app.services.serializers import user_out

router = APIRouter(prefix="/auth", tags=["auth"])
Auth = Depends(provide(AuthService))


@router.post("/login", response_model=UserOut)
async def login(body: LoginIn, request: Request, response: Response, svc: AuthService = Auth):
    return await svc.login(body.email, body.password, request, response)


@router.post("/logout", response_model=Message)
async def logout(response: Response, sess: UserSession = Depends(get_current_session), svc: AuthService = Auth):
    return await svc.logout(sess.id, response)


@router.get("/me", response_model=UserOut)
async def me(user: User = Depends(get_current_user)):
    return user_out(user, current_user_id=user.id)


@router.patch("/me/preferences", response_model=UserOut)
async def update_preferences(body: PreferencesIn, user: User = Depends(get_current_user), svc: AuthService = Auth):
    return await svc.update_preferences(user, body.language, body.theme)


@router.post("/change-password", response_model=Message)
async def change_password(body: ChangePasswordIn, sess: UserSession = Depends(get_current_session),
                          svc: AuthService = Auth):
    return await svc.change_password(sess, body.current_password, body.new_password)


@router.post("/forgot-password", response_model=Message)
async def forgot_password(body: ForgotPasswordIn, svc: AuthService = Auth):
    return await svc.forgot_password(body.email)


@router.post("/reset-password", response_model=Message)
async def reset_password(body: ResetPasswordIn, svc: AuthService = Auth):
    return await svc.reset_password(body.token, body.new_password)


# ---- Invitations (InvitationLoginView) ---------------------------------------

@router.get("/invitations/{token}", response_model=InvitationInfo)
async def invitation_info(token: str, svc: AuthService = Auth):
    return await svc.invitation_info(token)


@router.post("/invitations/{token}/accept", response_model=UserOut)
async def accept_invitation(token: str, body: InvitationAcceptIn, request: Request, response: Response,
                            svc: AuthService = Auth):
    return await svc.accept_invitation(token, body.password, body.language, body.theme, request, response)


@router.post("/invitations/{token}/request-new", response_model=Message)
async def request_new_invitation(token: str, svc: AuthService = Auth):
    return await svc.request_new_invitation(token)
