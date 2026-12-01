from datetime import datetime

from sqlalchemy import BigInteger, Boolean, DateTime, Float, ForeignKey, Integer, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, fk


class Building(Base):
    __tablename__ = "buildings"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)


class Room(Base):
    __tablename__ = "rooms"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    building_id: Mapped[str] = mapped_column(Text, ForeignKey(fk("buildings.id")))
    floor: Mapped[int] = mapped_column(Integer, default=0)
    map_x: Mapped[float] = mapped_column(Float, default=0)
    map_y: Mapped[float] = mapped_column(Float, default=0)
    map_w: Mapped[float] = mapped_column(Float, default=20)
    map_h: Mapped[float] = mapped_column(Float, default=20)
    projector_model: Mapped[str | None] = mapped_column(Text)
    connection_mode: Mapped[str] = mapped_column(Text, default="Ethernet")
    pjlink_supported: Mapped[bool] = mapped_column(Boolean, default=True)
    wifi_ssid: Mapped[str | None] = mapped_column(Text)
    public_token: Mapped[str] = mapped_column(Text, unique=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    building: Mapped[Building] = relationship(lazy="joined")
    state: Mapped["RoomState | None"] = relationship(lazy="joined", uselist=False, cascade="all, delete-orphan")
    gateway: Mapped["Gateway | None"] = relationship(lazy="joined", uselist=False)


class Gateway(Base):
    __tablename__ = "gateways"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    mac: Mapped[str] = mapped_column(Text, unique=True)
    room_id: Mapped[str | None] = mapped_column(Text, ForeignKey(fk("rooms.id"), ondelete="SET NULL"), unique=True)
    firmware_version: Mapped[str | None] = mapped_column(Text)
    firmware_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ip: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="discovered")
    first_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    claimed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class RoomState(Base):
    __tablename__ = "room_state"

    room_id: Mapped[str] = mapped_column(Text, ForeignKey(fk("rooms.id"), ondelete="CASCADE"), primary_key=True)
    gateway_led: Mapped[str] = mapped_column(Text, default="ok")
    internet_led: Mapped[str] = mapped_column(Text, default="ok")
    projector_led: Mapped[str] = mapped_column(Text, default="ok")
    session_led: Mapped[str] = mapped_column(Text, default="idle")
    wifi_status: Mapped[str] = mapped_column(Text, default="ok")
    last_heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    wifi_signal_dbm: Mapped[int | None] = mapped_column(Integer)
    wifi_channel: Mapped[int | None] = mapped_column(Integer)
    internet_ok: Mapped[bool | None] = mapped_column(Boolean)
    internet_latency_ms: Mapped[int | None] = mapped_column(Integer)
    internet_error: Mapped[str | None] = mapped_column(Text)
    projector_detail: Mapped[str | None] = mapped_column(Text)
    fault_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    diagnosis_headline: Mapped[str | None] = mapped_column(Text)
    diagnosis_next_step: Mapped[str | None] = mapped_column(Text)
    last_payload: Mapped[dict] = mapped_column(JSONB, default=dict)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    def leds(self) -> dict[str, str]:
        return {
            "gateway": self.gateway_led,
            "internet": self.internet_led,
            "projector": self.projector_led,
            "session": self.session_led,
        }


class RoomStateChange(Base):
    __tablename__ = "room_state_changes"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    room_id: Mapped[str] = mapped_column(Text, ForeignKey(fk("rooms.id"), ondelete="CASCADE"))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    component: Mapped[str] = mapped_column(Text)
    old_value: Mapped[str] = mapped_column(Text)
    new_value: Mapped[str] = mapped_column(Text)
    source: Mapped[str] = mapped_column(Text, default="mqtt")


class RoomEvent(Base):
    __tablename__ = "room_events"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    room_id: Mapped[str] = mapped_column(Text, ForeignKey(fk("rooms.id"), ondelete="CASCADE"))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    kind: Mapped[str] = mapped_column(Text)  # fault | recovery | session | command
    title: Mapped[str] = mapped_column(Text)
    # Session start only: seconds until the first usable image (None = no image). See sql/002_before_after.sql
    image_ready_sec: Mapped[int | None] = mapped_column(Integer, nullable=True)