from datetime import datetime

from sqlalchemy import BigInteger, Boolean, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, fk


class Role(Base):
    __tablename__ = "roles"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    name: Mapped[str] = mapped_column(Text, unique=True)
    summary: Mapped[str] = mapped_column(Text, default="")
    built_in: Mapped[bool] = mapped_column(Boolean, default=False)
    base_role: Mapped[str] = mapped_column(Text)  # Admin | Technician | Read-only | Custom
    permissions: Mapped[dict] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    first_name: Mapped[str] = mapped_column(Text)
    last_name: Mapped[str] = mapped_column(Text)
    email: Mapped[str] = mapped_column(Text)
    phone: Mapped[str | None] = mapped_column(Text)
    role_id: Mapped[int] = mapped_column(BigInteger, ForeignKey(fk("roles.id")))
    custom_role_label: Mapped[str | None] = mapped_column(Text)
    permissions: Mapped[dict] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(Text, default="invited")  # active | invited | disabled
    password_hash: Mapped[str | None] = mapped_column(Text)
    must_change_password: Mapped[bool] = mapped_column(Boolean, default=False)
    all_rooms: Mapped[bool] = mapped_column(Boolean, default=True)
    language: Mapped[str] = mapped_column(String, default="EN")
    theme: Mapped[str] = mapped_column(String, default="light")
    failed_login_count: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    role: Mapped[Role] = relationship(lazy="joined")
    scope_buildings: Mapped[list["UserScopeBuilding"]] = relationship(
        lazy="selectin", cascade="all, delete-orphan"
    )
    scope_rooms: Mapped[list["UserScopeRoom"]] = relationship(lazy="selectin", cascade="all, delete-orphan")

    @property
    def name(self) -> str:
        return f"{self.first_name} {self.last_name}".strip()

    def can(self, permission: str) -> bool:
        return bool((self.permissions or {}).get(permission, False))


class UserScopeBuilding(Base):
    __tablename__ = "user_scope_buildings"

    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey(fk("users.id"), ondelete="CASCADE"), primary_key=True)
    building_id: Mapped[str] = mapped_column(Text, ForeignKey(fk("buildings.id"), ondelete="CASCADE"), primary_key=True)


class UserScopeRoom(Base):
    __tablename__ = "user_scope_rooms"

    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey(fk("users.id"), ondelete="CASCADE"), primary_key=True)
    room_id: Mapped[str] = mapped_column(Text, ForeignKey(fk("rooms.id"), ondelete="CASCADE"), primary_key=True)


class UserSession(Base):
    __tablename__ = "user_sessions"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey(fk("users.id"), ondelete="CASCADE"))
    token_hash: Mapped[str] = mapped_column(Text, unique=True)
    ip: Mapped[str | None] = mapped_column(Text)
    user_agent: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    user: Mapped[User] = relationship(lazy="joined")


class UserToken(Base):
    __tablename__ = "user_tokens"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey(fk("users.id"), ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(Text)  # invite | password_reset
    token_hash: Mapped[str] = mapped_column(Text, unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    user: Mapped[User] = relationship(lazy="joined")


class AccessRequest(Base):
    __tablename__ = "access_requests"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey(fk("users.id"), ondelete="CASCADE"))
    area: Mapped[str] = mapped_column(Text, default="accounts")
    message: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="open")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
