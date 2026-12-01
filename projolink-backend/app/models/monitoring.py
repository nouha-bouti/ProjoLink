from datetime import datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, fk
from app.models.user import User


class Incident(Base):
    __tablename__ = "incidents"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    room_id: Mapped[str] = mapped_column(Text, ForeignKey(fk("rooms.id"), ondelete="CASCADE"))
    fault_type: Mapped[str] = mapped_column(Text)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    detected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolution: Mapped[str] = mapped_column(Text, default="open")  # open | auto | manual
    resolved_by_user_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey(fk("users.id"), ondelete="SET NULL")
    )

    resolved_by: Mapped[User | None] = relationship(lazy="joined")
    timeline: Mapped[list["IncidentTimeline"]] = relationship(
        lazy="selectin", order_by="IncidentTimeline.at", cascade="all, delete-orphan"
    )


class IncidentTimeline(Base):
    __tablename__ = "incident_timeline"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    incident_id: Mapped[int] = mapped_column(BigInteger, ForeignKey(fk("incidents.id"), ondelete="CASCADE"))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    label: Mapped[str] = mapped_column(Text)
    kind: Mapped[str] = mapped_column(Text)  # fault | info | ok


class Alert(Base):
    __tablename__ = "alerts"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    room_id: Mapped[str] = mapped_column(Text, ForeignKey(fk("rooms.id"), ondelete="CASCADE"))
    incident_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey(fk("incidents.id"), ondelete="SET NULL"))
    source: Mapped[str] = mapped_column(Text, default="system")  # system | teacher
    title: Mapped[str] = mapped_column(Text)
    detail: Mapped[str] = mapped_column(Text, default="")
    severity: Mapped[str] = mapped_column(Text)  # critical | warning
    status: Mapped[str] = mapped_column(Text, default="active")  # active | acknowledged | resolved
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    assigned_to_user_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey(fk("users.id"), ondelete="SET NULL")
    )
    resolved_by_user_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey(fk("users.id"), ondelete="SET NULL")
    )
    notes: Mapped[str] = mapped_column(Text, default="")
    leds_snapshot: Mapped[dict] = mapped_column(JSONB)
    suggested_fix: Mapped[str] = mapped_column(Text, default="")
    escalated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    assigned_to: Mapped[User | None] = relationship(foreign_keys=[assigned_to_user_id], lazy="joined")


class TeacherReport(Base):
    __tablename__ = "teacher_reports"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    room_id: Mapped[str] = mapped_column(Text, ForeignKey(fk("rooms.id"), ondelete="CASCADE"))
    alert_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey(fk("alerts.id"), ondelete="SET NULL"))
    message: Mapped[str | None] = mapped_column(Text)
    ip_hash: Mapped[str | None] = mapped_column(Text)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
