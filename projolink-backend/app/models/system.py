from datetime import datetime

from sqlalchemy import BigInteger, Boolean, DateTime, ForeignKey, Integer, Numeric, Text, func
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, fk


class Command(Base):
    __tablename__ = "commands"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    action: Mapped[str] = mapped_column(Text)
    issued_by_user_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey(fk("users.id"), ondelete="SET NULL"))
    issued_by_name: Mapped[str] = mapped_column(Text)
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    override_used: Mapped[bool] = mapped_column(Boolean, default=False)
    override_reason: Mapped[str | None] = mapped_column(Text)

    targets: Mapped[list["CommandTarget"]] = relationship(lazy="selectin", cascade="all, delete-orphan")


class CommandTarget(Base):
    __tablename__ = "command_targets"

    command_id: Mapped[int] = mapped_column(BigInteger, ForeignKey(fk("commands.id"), ondelete="CASCADE"), primary_key=True)
    room_id: Mapped[str] = mapped_column(Text, ForeignKey(fk("rooms.id"), ondelete="CASCADE"), primary_key=True)
    status: Mapped[str] = mapped_column(Text, default="sent")  # sent | confirmed | failed
    detail: Mapped[str | None] = mapped_column(Text)
    acked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AuditLog(Base):
    __tablename__ = "audit_log"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    user_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey(fk("users.id"), ondelete="SET NULL"))
    actor_name: Mapped[str] = mapped_column(Text)
    action: Mapped[str] = mapped_column(Text)
    room_ref: Mapped[str] = mapped_column(Text, default="—")
    result: Mapped[str] = mapped_column(Text)  # Success | Blocked | Failed
    is_override: Mapped[bool] = mapped_column(Boolean, default=False)
    reason: Mapped[str | None] = mapped_column(Text)
    meta: Mapped[dict] = mapped_column(JSONB, default=dict)


class SystemSettings(Base):
    __tablename__ = "system_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    heartbeat_timeout_sec: Mapped[int] = mapped_column(Integer, default=90)
    internet_test_period_sec: Mapped[int] = mapped_column(Integer, default=60)
    email_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    email_recipients: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list)
    escalate_after_min: Mapped[int] = mapped_column(Integer, default=15)
    broker_host: Mapped[str] = mapped_column(Text, default="mqtt.campus-av.local")
    broker_port: Mapped[int] = mapped_column(Integer, default=8883)
    broker_tls: Mapped[bool] = mapped_column(Boolean, default=True)
    theme_preference: Mapped[str] = mapped_column(Text, default="light")
    # "Before ProjoLink" baseline for the Statistics banner (sql/002_before_after.sql)
    baseline_first_image_min: Mapped[float] = mapped_column(Numeric(5, 1, asdecimal=False), default=14)
    baseline_first_try_pct: Mapped[float] = mapped_column(Numeric(4, 1, asdecimal=False), default=71)
    baseline_note: Mapped[str] = mapped_column(Text, default="Pre-gateway HDMI & Wi-Fi baseline")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_by_user_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey(fk("users.id"), ondelete="SET NULL"))


class CompatibilityRun(Base):
    __tablename__ = "compatibility_runs"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    target_label: Mapped[str] = mapped_column(Text)
    gateway_mac: Mapped[str | None] = mapped_column(Text)
    room_id: Mapped[str | None] = mapped_column(Text, ForeignKey(fk("rooms.id"), ondelete="SET NULL"))
    requested_by_user_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey(fk("users.id"), ondelete="SET NULL")
    )
    checks: Mapped[list[str]] = mapped_column(ARRAY(Text))
    status: Mapped[str] = mapped_column(Text, default="running")
    results: Mapped[dict] = mapped_column(JSONB, default=dict)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))