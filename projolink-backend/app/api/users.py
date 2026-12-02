from fastapi import APIRouter, Depends, Query

from app.api.providers import provide
from app.core.deps import get_current_user, require
from app.core.permissions import ROLE_PRESETS
from app.models import User
from app.schemas.common import Message
from app.schemas.monitoring import AuditOut
from app.schemas.users import (
    AccessRequestIn, RoleCreate, RoleOut, RoleUpdate, UserCreate, UserCreated, UserOut, UserUpdate,
)
from app.services.serializers import audit_out
from app.services.users import AccountService

router = APIRouter(tags=["accounts"])
manage = require("manageAccounts")
Accounts = Depends(provide(AccountService))


# ---- Users -------------------------------------------------------------------

@router.get("/users", response_model=list[UserOut])
async def list_users(status_filter: str | None = Query(None, alias="status"), q: str | None = None,
                     me: User = Depends(manage), svc: AccountService = Accounts):
    return await svc.list(me, status_filter, q)


@router.post("/users", response_model=UserCreated, status_code=201)
async def create_user(body: UserCreate, me: User = Depends(manage), svc: AccountService = Accounts):
    return await svc.create(me, body)


@router.patch("/users/{user_id}", response_model=UserOut)
async def update_user(user_id: int, body: UserUpdate, me: User = Depends(manage), svc: AccountService = Accounts):
    return await svc.update(me, user_id, body)


@router.delete("/users/{user_id}", response_model=Message)
async def delete_user(user_id: int, undo: bool = False, me: User = Depends(manage), svc: AccountService = Accounts):
    return await svc.delete(me, user_id, undo)


@router.post("/users/{user_id}/disable", response_model=UserOut)
async def disable_user(user_id: int, me: User = Depends(manage), svc: AccountService = Accounts):
    return await svc.disable(me, user_id)


@router.post("/users/{user_id}/enable", response_model=UserOut)
async def enable_user(user_id: int, me: User = Depends(manage), svc: AccountService = Accounts):
    return await svc.enable(me, user_id)


@router.post("/users/{user_id}/reset-password", response_model=Message)
async def send_reset(user_id: int, me: User = Depends(manage), svc: AccountService = Accounts):
    return await svc.send_reset(me, user_id)


@router.post("/users/{user_id}/force-sign-out", response_model=Message)
async def force_sign_out(user_id: int, me: User = Depends(manage), svc: AccountService = Accounts):
    return await svc.force_sign_out(me, user_id)


@router.post("/users/{user_id}/resend-invite", response_model=UserCreated)
async def resend_invite(user_id: int, me: User = Depends(manage), svc: AccountService = Accounts):
    return await svc.resend_invite(me, user_id)


@router.delete("/users/{user_id}/invite", response_model=Message)
async def cancel_invite(user_id: int, me: User = Depends(manage), svc: AccountService = Accounts):
    return await svc.cancel_invite(me, user_id)


@router.post("/users/invites/resend-expired", response_model=Message)
async def resend_expired(me: User = Depends(manage), svc: AccountService = Accounts):
    return await svc.resend_expired(me)


@router.get("/users/{user_id}/activity", response_model=list[AuditOut])
async def user_activity(user_id: int, limit: int = 50, me: User = Depends(manage), svc: AccountService = Accounts):
    return [audit_out(r) for r in await svc.activity(user_id, limit)]


@router.post("/access-requests", response_model=Message, status_code=201)
async def request_access(body: AccessRequestIn, me: User = Depends(get_current_user), svc: AccountService = Accounts):
    return await svc.request_access(me, body)


# ---- Roles -------------------------------------------------------------------

@router.get("/roles", response_model=list[RoleOut])
async def list_roles(_: User = Depends(get_current_user), svc: AccountService = Accounts):
    return await svc.list_roles()


@router.post("/roles", response_model=RoleOut, status_code=201)
async def create_role(body: RoleCreate, me: User = Depends(manage), svc: AccountService = Accounts):
    return await svc.create_role(me, body)


@router.patch("/roles/{role_id}", response_model=RoleOut)
async def update_role(role_id: int, body: RoleUpdate, me: User = Depends(manage), svc: AccountService = Accounts):
    return await svc.update_role(me, role_id, body)


@router.delete("/roles/{role_id}", response_model=Message)
async def delete_role(role_id: int, me: User = Depends(manage), svc: AccountService = Accounts):
    return await svc.delete_role(me, role_id)


@router.get("/roles/presets", response_model=dict[str, dict[str, bool]])
async def role_presets(_: User = Depends(get_current_user)):
    return ROLE_PRESETS
