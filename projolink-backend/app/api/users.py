from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.deps import get_current_user, require
from app.core.permissions import ROLE_PRESETS, normalize_permissions
from app.core.security import hash_password, password_problems, utcnow
from app.db.session import get_db
from app.models import AccessRequest, AuditLog, Role, User
from app.schemas.common import Message
from app.schemas.monitoring import AuditOut
from app.schemas.users import (
    AccessRequestIn, RoleCreate, RoleOut, RoleUpdate, UserCreate, UserCreated, UserOut, UserUpdate,
)
from app.services.audit import audit
from app.services.auth import invite_url, issue_token, reset_url, revoke_all_sessions
from app.services.email import send_email_background
from app.services.serializers import audit_out
from app.services.users import (
    apply_scope, ensure_not_last_admin, latest_invites, load_role, load_user, users_out,
)

router = APIRouter(tags=["accounts"])
manage = require("manageAccounts")


def _send_invite(user: User, raw: str) -> None:
    send_email_background(
        [user.email], "You're invited to ProjoLink",
        f"Hello {user.first_name},\n\nYou have been given a ProjoLink account. "
        f"Set your password within {settings.INVITE_TTL_HOURS} hours:\n{invite_url(raw)}\n",
    )


# ---- Users -------------------------------------------------------------------

@router.get("/users", response_model=list[UserOut])
async def list_users(status_filter: str | None = Query(None, alias="status"), q: str | None = None,
                     me: User = Depends(manage), db: AsyncSession = Depends(get_db)):
    query = select(User).order_by(User.first_name, User.last_name)
    if status_filter:
        query = query.where(User.status == status_filter)
    if q:
        like = f"%{q.lower()}%"
        query = query.where(func.lower(User.first_name + " " + User.last_name + " " + User.email).like(like))
    users = list((await db.execute(query)).unique().scalars().all())
    return await users_out(db, users, me.id)


@router.post("/users", response_model=UserCreated, status_code=201)
async def create_user(body: UserCreate, me: User = Depends(manage), db: AsyncSession = Depends(get_db)):
    exists = (await db.execute(select(User.id).where(func.lower(User.email) == body.email.lower()))).first()
    if exists:
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this e-mail already exists.")
    role = await load_role(db, body.role_id)
    user = User(
        first_name=body.first_name.strip(), last_name=body.last_name.strip(), email=body.email.lower(),
        phone=body.phone or None, role_id=role.id, custom_role_label=body.custom_role_label,
        permissions=body.permissions.as_dict() if body.permissions else normalize_permissions(role.permissions),
        status="invited" if body.access_mode == "invite" else "active",
    )
    if body.access_mode == "temp_password":
        if not body.temp_password:
            raise HTTPException(422, "temp_password is required for this access mode.")
        problems = password_problems(body.temp_password)
        if problems:
            raise HTTPException(422, " ".join(problems))
        user.password_hash = hash_password(body.temp_password)
        user.must_change_password = True
    apply_scope(user, body.room_scope)
    db.add(user)
    await db.flush()
    user.role = role

    raw = None
    if body.access_mode == "invite":
        raw = await issue_token(db, user, "invite")
    audit(db, me, f"Created {role.name} account for {user.name} "
                  f"({'48 h invite' if raw else 'temp password'})", "ALL")
    await db.commit()
    if raw:
        _send_invite(user, raw)
    out = (await users_out(db, [user], me.id))[0]
    return UserCreated(user=out, dev_invite_url=invite_url(raw) if raw and settings.is_dev else None)


@router.patch("/users/{user_id}", response_model=UserOut)
async def update_user(user_id: int, body: UserUpdate, me: User = Depends(manage), db: AsyncSession = Depends(get_db)):
    user = await load_user(db, user_id)
    if body.email and body.email.lower() != user.email.lower():
        clash = (await db.execute(select(User.id).where(func.lower(User.email) == body.email.lower()))).first()
        if clash:
            raise HTTPException(409, "An account with this e-mail already exists.")
        user.email = body.email.lower()
    for field in ("first_name", "last_name", "phone", "custom_role_label"):
        value = getattr(body, field)
        if value is not None:
            setattr(user, field, value)

    if body.role_id is not None and body.role_id != user.role_id:
        role = await load_role(db, body.role_id)
        if user.can("manageAccounts") and not role.permissions.get("manageAccounts"):
            await ensure_not_last_admin(db, user)
        user.role_id = role.id
        user.role = role
        user.permissions = normalize_permissions(role.permissions)
    if body.permissions is not None:
        new_perms = body.permissions.as_dict()
        if user.can("manageAccounts") and not new_perms["manageAccounts"]:
            await ensure_not_last_admin(db, user)
        user.permissions = new_perms
    if body.room_scope is not None:
        apply_scope(user, body.room_scope)

    audit(db, me, f"Updated account {user.name} · {body.change_summary or 'profile changes'}", "ALL")
    await db.commit()
    return (await users_out(db, [user], me.id))[0]


@router.delete("/users/{user_id}", response_model=Message)
async def delete_user(user_id: int, undo: bool = False, me: User = Depends(manage), db: AsyncSession = Depends(get_db)):
    user = await load_user(db, user_id)
    if user.id == me.id:
        raise HTTPException(409, "You cannot delete the account you are signed in with.")
    await ensure_not_last_admin(db, user)
    name = user.name
    await db.delete(user)
    audit(db, me, f"Undid account creation for {name}" if undo else f"Deleted account for {name}")
    await db.commit()
    return Message(detail=f"{name} deleted.")


@router.post("/users/{user_id}/disable", response_model=UserOut)
async def disable_user(user_id: int, me: User = Depends(manage), db: AsyncSession = Depends(get_db)):
    user = await load_user(db, user_id)
    if user.id == me.id:
        raise HTTPException(409, "You cannot disable your own account.")
    await ensure_not_last_admin(db, user)
    user.status = "disabled"
    await revoke_all_sessions(db, user.id)
    audit(db, me, f"Disabled account for {user.name}")
    await db.commit()
    return (await users_out(db, [user], me.id))[0]


@router.post("/users/{user_id}/enable", response_model=UserOut)
async def enable_user(user_id: int, me: User = Depends(manage), db: AsyncSession = Depends(get_db)):
    user = await load_user(db, user_id)
    user.status = "active" if user.password_hash else "invited"
    audit(db, me, f"Enabled account for {user.name}")
    await db.commit()
    return (await users_out(db, [user], me.id))[0]


@router.post("/users/{user_id}/reset-password", response_model=Message)
async def send_reset(user_id: int, me: User = Depends(manage), db: AsyncSession = Depends(get_db)):
    user = await load_user(db, user_id)
    raw = await issue_token(db, user, "password_reset")
    audit(db, me, f"Sent password reset link to {user.name}")
    await db.commit()
    send_email_background([user.email], "ProjoLink password reset",
                          f"Hello {user.first_name},\n\nAn administrator sent you a reset link:\n{reset_url(raw)}\n")
    return Message(detail=f"Reset link sent to {user.email}.")


@router.post("/users/{user_id}/force-sign-out", response_model=Message)
async def force_sign_out(user_id: int, me: User = Depends(manage), db: AsyncSession = Depends(get_db)):
    user = await load_user(db, user_id)
    await revoke_all_sessions(db, user.id)
    audit(db, me, f"Forced sign-out everywhere for {user.name}")
    await db.commit()
    return Message(detail=f"All sessions signed out for {user.name}.")


@router.post("/users/{user_id}/resend-invite", response_model=UserCreated)
async def resend_invite(user_id: int, me: User = Depends(manage), db: AsyncSession = Depends(get_db)):
    user = await load_user(db, user_id)
    if user.status != "invited":
        raise HTTPException(409, "This account is not waiting for an invitation.")
    raw = await issue_token(db, user, "invite")
    audit(db, me, f"Resent 48 h invitation to {user.name}")
    await db.commit()
    _send_invite(user, raw)
    out = (await users_out(db, [user], me.id))[0]
    return UserCreated(user=out, dev_invite_url=invite_url(raw) if settings.is_dev else None)


@router.delete("/users/{user_id}/invite", response_model=Message)
async def cancel_invite(user_id: int, me: User = Depends(manage), db: AsyncSession = Depends(get_db)):
    user = await load_user(db, user_id)
    if user.status != "invited":
        raise HTTPException(409, "Only pending invitations can be cancelled.")
    name = user.name
    await db.delete(user)
    audit(db, me, f"Cancelled pending invitation for {name}")
    await db.commit()
    return Message(detail=f"Invitation for {name} cancelled.")


@router.post("/users/invites/resend-expired", response_model=Message)
async def resend_expired(me: User = Depends(manage), db: AsyncSession = Depends(get_db)):
    invited = list((await db.execute(select(User).where(User.status == "invited"))).unique().scalars().all())
    latest = await latest_invites(db, [u.id for u in invited])
    now = utcnow()
    expired = [u for u in invited if u.id not in latest or latest[u.id].expires_at <= now]
    sent = []
    for u in expired:
        sent.append((u, await issue_token(db, u, "invite")))
    audit(db, me, f"Resent {len(sent)} expired invitations")
    await db.commit()
    for u, raw in sent:
        _send_invite(u, raw)
    return Message(detail=f"Resent {len(sent)} invitations.")


@router.get("/users/{user_id}/activity", response_model=list[AuditOut])
async def user_activity(user_id: int, limit: int = 50, me: User = Depends(manage), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(AuditLog).where(AuditLog.user_id == user_id)
                             .order_by(AuditLog.at.desc()).limit(min(limit, 200)))).scalars().all()
    return [audit_out(r) for r in rows]


@router.post("/access-requests", response_model=Message, status_code=201)
async def request_access(body: AccessRequestIn, me: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    db.add(AccessRequest(user_id=me.id, area=body.area, message=body.message))
    audit(db, me, f"Requested Admin access for {body.area.capitalize()} area")
    await db.commit()
    return Message(detail="Request sent to your administrators.")


# ---- Roles -------------------------------------------------------------------

@router.get("/roles", response_model=list[RoleOut])
async def list_roles(_: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    return (await db.execute(select(Role).order_by(Role.built_in.desc(), Role.name))).scalars().all()


@router.post("/roles", response_model=RoleOut, status_code=201)
async def create_role(body: RoleCreate, me: User = Depends(manage), db: AsyncSession = Depends(get_db)):
    if (await db.execute(select(Role.id).where(func.lower(Role.name) == body.name.lower()))).first():
        raise HTTPException(409, "A role with this name already exists.")
    role = Role(name=body.name, summary=body.summary, built_in=False, base_role="Custom",
                permissions=body.permissions.as_dict())
    db.add(role)
    audit(db, me, f'Created custom role "{role.name}"')
    await db.commit()
    return role


@router.patch("/roles/{role_id}", response_model=RoleOut)
async def update_role(role_id: int, body: RoleUpdate, me: User = Depends(manage), db: AsyncSession = Depends(get_db)):
    role = await load_role(db, role_id)
    if role.built_in:
        raise HTTPException(409, "Built-in roles cannot be edited.")
    if body.name:
        role.name = body.name
    if body.summary is not None:
        role.summary = body.summary
    if body.permissions:
        role.permissions = body.permissions.as_dict()
    audit(db, me, f'Updated custom role "{role.name}"')
    await db.commit()
    return role


@router.delete("/roles/{role_id}", response_model=Message)
async def delete_role(role_id: int, me: User = Depends(manage), db: AsyncSession = Depends(get_db)):
    role = await load_role(db, role_id)
    if role.built_in:
        raise HTTPException(409, "Built-in roles cannot be deleted.")
    in_use = (await db.execute(select(func.count()).select_from(User).where(User.role_id == role.id))).scalar_one()
    if in_use:
        raise HTTPException(409, f"{in_use} account(s) still use this role.")
    await db.delete(role)
    audit(db, me, f'Deleted custom role "{role.name}"')
    await db.commit()
    return Message(detail="Role deleted.")


@router.get("/roles/presets", response_model=dict[str, dict[str, bool]])
async def role_presets(_: User = Depends(get_current_user)):
    return ROLE_PRESETS
