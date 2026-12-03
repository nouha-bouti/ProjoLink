from __future__ import annotations

from datetime import datetime

from sqlalchemy import func, select, update

from app.models import AccessRequest, Role, User, UserSession, UserToken
from app.repositories.base import Repository


class UserRepository(Repository[User]):
    model = User

    async def by_id(self, user_id: int) -> User | None:
        return await self._one(select(User).where(User.id == user_id))

    async def by_email(self, email: str) -> User | None:
        return await self._one(select(User).where(func.lower(User.email) == email.lower()))

    async def email_taken(self, email: str) -> bool:
        return (await self.db.execute(select(User.id).where(func.lower(User.email) == email.lower()))).first() is not None

    async def search(self, status: str | None, text: str | None) -> list[User]:
        q = select(User).order_by(User.first_name, User.last_name)
        if status:
            q = q.where(User.status == status)
        if text:
            like = f"%{text.lower()}%"
            q = q.where(func.lower(User.first_name + " " + User.last_name + " " + User.email).like(like))
        return await self._list(q)

    async def with_status(self, status: str) -> list[User]:
        return await self._list(select(User).where(User.status == status))

    async def count_active_admins(self, exclude_user_id: int | None = None) -> int:
        q = select(func.count()).select_from(User).where(
            User.status == "active", User.permissions["manageAccounts"].astext == "true"
        )
        if exclude_user_id is not None:
            q = q.where(User.id != exclude_user_id)
        return (await self.db.execute(q)).scalar_one()

    async def count_with_role(self, role_id: int) -> int:
        return (await self.db.execute(select(func.count()).select_from(User).where(User.role_id == role_id))).scalar_one()


class RoleRepository(Repository[Role]):
    model = Role

    async def list_ordered(self) -> list[Role]:
        return await self._scalars(select(Role).order_by(Role.built_in.desc(), Role.name))

    async def name_taken(self, name: str) -> bool:
        return (await self.db.execute(select(Role.id).where(func.lower(Role.name) == name.lower()))).first() is not None


class TokenRepository(Repository[UserToken]):
    """One-time e-mail tokens (48 h invitations, password resets). Only hashes are stored."""

    model = UserToken

    async def by_hash(self, token_hash: str, kind: str) -> UserToken | None:
        return await self._one(select(UserToken).where(UserToken.token_hash == token_hash, UserToken.kind == kind))

    async def invalidate_unused(self, user_id: int, kind: str, at: datetime) -> None:
        await self.db.execute(
            update(UserToken)
            .where(UserToken.user_id == user_id, UserToken.kind == kind, UserToken.used_at.is_(None))
            .values(used_at=at)
        )

    async def invites_newest_first(self, user_ids: list[int]) -> list[UserToken]:
        return await self._list(
            select(UserToken)
            .where(UserToken.user_id.in_(user_ids), UserToken.kind == "invite")
            .order_by(UserToken.created_at.desc())
        )


class SessionRepository(Repository[UserSession]):
    model = UserSession

    async def by_hash(self, token_hash: str) -> UserSession | None:
        return (await self.db.execute(select(UserSession).where(UserSession.token_hash == token_hash))).scalar_one_or_none()

    async def revoke_all(self, user_id: int, at: datetime) -> None:
        await self.db.execute(
            update(UserSession)
            .where(UserSession.user_id == user_id, UserSession.revoked_at.is_(None))
            .values(revoked_at=at)
        )


class AccessRequestRepository(Repository[AccessRequest]):
    model = AccessRequest
