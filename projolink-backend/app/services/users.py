from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Role, User, UserScopeBuilding, UserScopeRoom, UserToken
from app.schemas.users import RoomScope, UserOut
from app.services.serializers import user_out


async def load_user(db: AsyncSession, user_id: int) -> User:
    user = (await db.execute(select(User).where(User.id == user_id))).unique().scalar_one_or_none()
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Account not found.")
    return user


async def load_role(db: AsyncSession, role_id: int) -> Role:
    role = await db.get(Role, role_id)
    if role is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Unknown role.")
    return role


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


async def count_active_admins(db: AsyncSession, exclude_user_id: int | None = None) -> int:
    q = select(func.count()).select_from(User).where(
        User.status == "active", User.permissions["manageAccounts"].astext == "true"
    )
    if exclude_user_id is not None:
        q = q.where(User.id != exclude_user_id)
    return (await db.execute(q)).scalar_one()


async def ensure_not_last_admin(db: AsyncSession, user: User) -> None:
    if user.can("manageAccounts") and await count_active_admins(db, exclude_user_id=user.id) == 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "The last remaining Admin cannot be removed or demoted.")


async def latest_invites(db: AsyncSession, user_ids: list[int]) -> dict[int, UserToken]:
    if not user_ids:
        return {}
    rows = (
        await db.execute(
            select(UserToken)
            .where(UserToken.user_id.in_(user_ids), UserToken.kind == "invite")
            .order_by(UserToken.created_at.desc())
        )
    ).unique().scalars().all()
    latest: dict[int, UserToken] = {}
    for t in rows:
        latest.setdefault(t.user_id, t)
    return latest


async def users_out(db: AsyncSession, users: list[User], current_user_id: int) -> list[UserOut]:
    invites = await latest_invites(db, [u.id for u in users if u.status == "invited"])
    out = []
    for u in users:
        inv = invites.get(u.id)
        out.append(user_out(u, current_user_id=current_user_id,
                            invite_expires_at=inv.expires_at if inv else None,
                            invite_sent_at=inv.created_at if inv else None))
    return out
