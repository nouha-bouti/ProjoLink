"""Staff accounts, room scopes, custom roles and access requests (Manage → Accounts)."""

from __future__ import annotations

from app.core.config import settings
from app.core.errors import Conflict, NotFound, Unprocessable
from app.core.permissions import normalize_permissions
from app.core.security import hash_password, password_problems, utcnow
from app.models import AccessRequest, AuditLog, Role, User, UserScopeBuilding, UserScopeRoom, UserToken
from app.repositories import AccessRequestRepository, AuditRepository, RoleRepository, TokenRepository, UserRepository
from app.schemas.common import Message
from app.schemas.users import AccessRequestIn, RoleCreate, RoleUpdate, RoomScope, UserCreate, UserCreated, UserOut, UserUpdate
from app.services.audit import audit
from app.services.auth import AuthService, invite_url, reset_url
from app.services.base import Service
from app.services.email import send_email_background
from app.services.serializers import user_out


def apply_scope(user: User, scope: RoomScope) -> None:
    """Diff the scope lists so unchanged rows are kept (avoids delete+insert PK clashes)."""
    user.all_rooms = scope.all_rooms
    want_b = set() if scope.all_rooms else set(scope.buildings)
    want_r = set() if scope.all_rooms else {r.upper() for r in scope.rooms}

    for row in list(user.scope_buildings):
        if row.building_id not in want_b:
            user.scope_buildings.remove(row)
    have_b = {row.building_id for row in user.scope_buildings}
    user.scope_buildings.extend(UserScopeBuilding(building_id=b) for b in sorted(want_b - have_b))

    for row in list(user.scope_rooms):
        if row.room_id not in want_r:
            user.scope_rooms.remove(row)
    have_r = {row.room_id for row in user.scope_rooms}
    user.scope_rooms.extend(UserScopeRoom(room_id=r) for r in sorted(want_r - have_r))


def _send_invite(user: User, raw: str) -> None:
    send_email_background(
        [user.email], "You're invited to ProjoLink",
        f"Hello {user.first_name},\n\nYou have been given a ProjoLink account. "
        f"Set your password within {settings.INVITE_TTL_HOURS} hours:\n{invite_url(raw)}\n",
    )


class AccountService(Service):
    def __init__(self, db):
        super().__init__(db)
        self.users = UserRepository(db)
        self.roles = RoleRepository(db)
        self.tokens = TokenRepository(db)
        self.auth = AuthService(db)

    # ---- lookups -------------------------------------------------------------------------------
    async def load_user(self, user_id: int) -> User:
        user = await self.users.by_id(user_id)
        if user is None:
            raise NotFound("Account not found.")
        return user

    async def load_role(self, role_id: int) -> Role:
        role = await self.roles.get(role_id)
        if role is None:
            raise Unprocessable("Unknown role.")
        return role

    async def ensure_not_last_admin(self, user: User) -> None:
        if user.can("manageAccounts") and await self.users.count_active_admins(exclude_user_id=user.id) == 0:
            raise Conflict("The last remaining Admin cannot be removed or demoted.")

    async def latest_invites(self, user_ids: list[int]) -> dict[int, UserToken]:
        if not user_ids:
            return {}
        latest: dict[int, UserToken] = {}
        for t in await self.tokens.invites_newest_first(user_ids):
            latest.setdefault(t.user_id, t)
        return latest

    async def to_out(self, users: list[User], current_user_id: int) -> list[UserOut]:
        invites = await self.latest_invites([u.id for u in users if u.status == "invited"])
        out = []
        for u in users:
            inv = invites.get(u.id)
            out.append(user_out(u, current_user_id=current_user_id,
                                invite_expires_at=inv.expires_at if inv else None,
                                invite_sent_at=inv.created_at if inv else None))
        return out

    async def _one_out(self, user: User, me: User) -> UserOut:
        return (await self.to_out([user], me.id))[0]

    # ---- users ----------------------------------------------------------------------------------
    async def list(self, me: User, status: str | None, q: str | None) -> list[UserOut]:
        return await self.to_out(await self.users.search(status, q), me.id)

    async def create(self, me: User, body: UserCreate) -> UserCreated:
        if await self.users.email_taken(body.email):
            raise Conflict("An account with this e-mail already exists.")
        role = await self.load_role(body.role_id)
        user = User(
            first_name=body.first_name.strip(), last_name=body.last_name.strip(), email=body.email.lower(),
            phone=body.phone or None, role_id=role.id, custom_role_label=body.custom_role_label,
            permissions=body.permissions.as_dict() if body.permissions else normalize_permissions(role.permissions),
            status="invited" if body.access_mode == "invite" else "active",
        )
        if body.access_mode == "temp_password":
            if not body.temp_password:
                raise Unprocessable("temp_password is required for this access mode.")
            problems = password_problems(body.temp_password)
            if problems:
                raise Unprocessable(" ".join(problems))
            user.password_hash = hash_password(body.temp_password)
            user.must_change_password = True
        apply_scope(user, body.room_scope)
        self.users.add(user)
        await self.db.flush()
        user.role = role

        raw = None
        if body.access_mode == "invite":
            raw = await self.auth.issue_token(user, "invite")
        audit(self.db, me, f"Created {role.name} account for {user.name} "
                           f"({'48 h invite' if raw else 'temp password'})", "ALL")
        await self.db.commit()
        if raw:
            _send_invite(user, raw)
        out = await self._one_out(user, me)
        return UserCreated(user=out, dev_invite_url=invite_url(raw) if raw and settings.is_dev else None)

    async def update(self, me: User, user_id: int, body: UserUpdate) -> UserOut:
        user = await self.load_user(user_id)
        if body.email and body.email.lower() != user.email.lower():
            if await self.users.email_taken(body.email):
                raise Conflict("An account with this e-mail already exists.")
            user.email = body.email.lower()
        for field in ("first_name", "last_name", "phone", "custom_role_label"):
            value = getattr(body, field)
            if value is not None:
                setattr(user, field, value)

        if body.role_id is not None and body.role_id != user.role_id:
            role = await self.load_role(body.role_id)
            if user.can("manageAccounts") and not role.permissions.get("manageAccounts"):
                await self.ensure_not_last_admin(user)
            user.role_id = role.id
            user.role = role
            user.permissions = normalize_permissions(role.permissions)
        if body.permissions is not None:
            new_perms = body.permissions.as_dict()
            if user.can("manageAccounts") and not new_perms["manageAccounts"]:
                await self.ensure_not_last_admin(user)
            user.permissions = new_perms
        if body.room_scope is not None:
            apply_scope(user, body.room_scope)

        audit(self.db, me, f"Updated account {user.name} · {body.change_summary or 'profile changes'}", "ALL")
        await self.db.commit()
        return await self._one_out(user, me)

    async def delete(self, me: User, user_id: int, undo: bool) -> Message:
        user = await self.load_user(user_id)
        if user.id == me.id:
            raise Conflict("You cannot delete the account you are signed in with.")
        await self.ensure_not_last_admin(user)
        name = user.name
        await self.users.delete(user)
        audit(self.db, me, f"Undid account creation for {name}" if undo else f"Deleted account for {name}")
        await self.db.commit()
        return Message(detail=f"{name} deleted.")

    async def disable(self, me: User, user_id: int) -> UserOut:
        user = await self.load_user(user_id)
        if user.id == me.id:
            raise Conflict("You cannot disable your own account.")
        await self.ensure_not_last_admin(user)
        user.status = "disabled"
        await self.auth.revoke_all_sessions(user.id)
        audit(self.db, me, f"Disabled account for {user.name}")
        await self.db.commit()
        return await self._one_out(user, me)

    async def enable(self, me: User, user_id: int) -> UserOut:
        user = await self.load_user(user_id)
        user.status = "active" if user.password_hash else "invited"
        audit(self.db, me, f"Enabled account for {user.name}")
        await self.db.commit()
        return await self._one_out(user, me)

    async def send_reset(self, me: User, user_id: int) -> Message:
        user = await self.load_user(user_id)
        raw = await self.auth.issue_token(user, "password_reset")
        audit(self.db, me, f"Sent password reset link to {user.name}")
        await self.db.commit()
        send_email_background([user.email], "ProjoLink password reset",
                              f"Hello {user.first_name},\n\nAn administrator sent you a reset link:\n{reset_url(raw)}\n")
        return Message(detail=f"Reset link sent to {user.email}.")

    async def force_sign_out(self, me: User, user_id: int) -> Message:
        user = await self.load_user(user_id)
        await self.auth.revoke_all_sessions(user.id)
        audit(self.db, me, f"Forced sign-out everywhere for {user.name}")
        await self.db.commit()
        return Message(detail=f"All sessions signed out for {user.name}.")

    async def resend_invite(self, me: User, user_id: int) -> UserCreated:
        user = await self.load_user(user_id)
        if user.status != "invited":
            raise Conflict("This account is not waiting for an invitation.")
        raw = await self.auth.issue_token(user, "invite")
        audit(self.db, me, f"Resent 48 h invitation to {user.name}")
        await self.db.commit()
        _send_invite(user, raw)
        out = await self._one_out(user, me)
        return UserCreated(user=out, dev_invite_url=invite_url(raw) if settings.is_dev else None)

    async def cancel_invite(self, me: User, user_id: int) -> Message:
        user = await self.load_user(user_id)
        if user.status != "invited":
            raise Conflict("Only pending invitations can be cancelled.")
        name = user.name
        await self.users.delete(user)
        audit(self.db, me, f"Cancelled pending invitation for {name}")
        await self.db.commit()
        return Message(detail=f"Invitation for {name} cancelled.")

    async def resend_expired(self, me: User) -> Message:
        invited = await self.users.with_status("invited")
        latest = await self.latest_invites([u.id for u in invited])
        now = utcnow()
        expired = [u for u in invited if u.id not in latest or latest[u.id].expires_at <= now]
        sent = []
        for u in expired:
            sent.append((u, await self.auth.issue_token(u, "invite")))
        audit(self.db, me, f"Resent {len(sent)} expired invitations")
        await self.db.commit()
        for u, raw in sent:
            _send_invite(u, raw)
        return Message(detail=f"Resent {len(sent)} invitations.")

    async def activity(self, user_id: int, limit: int) -> list[AuditLog]:
        return await AuditRepository(self.db).for_user(user_id, min(limit, 200))

    async def request_access(self, me: User, body: AccessRequestIn) -> Message:
        AccessRequestRepository(self.db).add(AccessRequest(user_id=me.id, area=body.area, message=body.message))
        audit(self.db, me, f"Requested Admin access for {body.area.capitalize()} area")
        await self.db.commit()
        return Message(detail="Request sent to your administrators.")

    # ---- roles ----------------------------------------------------------------------------------
    async def list_roles(self) -> list[Role]:
        return await self.roles.list_ordered()

    async def create_role(self, me: User, body: RoleCreate) -> Role:
        if await self.roles.name_taken(body.name):
            raise Conflict("A role with this name already exists.")
        role = self.roles.add(Role(name=body.name, summary=body.summary, built_in=False, base_role="Custom",
                                   permissions=body.permissions.as_dict()))
        audit(self.db, me, f'Created custom role "{role.name}"')
        await self.db.commit()
        return role

    async def update_role(self, me: User, role_id: int, body: RoleUpdate) -> Role:
        role = await self.load_role(role_id)
        if role.built_in:
            raise Conflict("Built-in roles cannot be edited.")
        if body.name:
            role.name = body.name
        if body.summary is not None:
            role.summary = body.summary
        if body.permissions:
            role.permissions = body.permissions.as_dict()
        audit(self.db, me, f'Updated custom role "{role.name}"')
        await self.db.commit()
        return role

    async def delete_role(self, me: User, role_id: int) -> Message:
        role = await self.load_role(role_id)
        if role.built_in:
            raise Conflict("Built-in roles cannot be deleted.")
        in_use = await self.users.count_with_role(role.id)
        if in_use:
            raise Conflict(f"{in_use} account(s) still use this role.")
        await self.roles.delete(role)
        audit(self.db, me, f'Deleted custom role "{role.name}"')
        await self.db.commit()
        return Message(detail="Role deleted.")
