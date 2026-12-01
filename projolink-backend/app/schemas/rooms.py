from datetime import datetime
from typing import Literal

from pydantic import Field

from app.schemas.common import Leds, MapPos, Schema


class BuildingOut(Schema):
    id: str
    name: str
    floors: list[int]
    room_count: int


class BuildingIn(Schema):
    id: str = Field(min_length=1, max_length=4)
    name: str
    sort_order: int = 0


class InternetTest(Schema):
    ok: bool | None = None
    latency_ms: int | None = None
    error: str | None = None


class RoomOut(Schema):
    id: str
    name: str
    building: str
    building_name: str
    floor: int
    leds: Leds
    gateway_mac: str | None = None
    gateway_version: str | None = None
    last_update: datetime | None = None  # firmware update date
    last_heartbeat_at: datetime | None = None
    last_heartbeat_sec: int | None = None
    latency_ms: int | None = None
    wifi_signal_dbm: int | None = None
    wifi_channel: int | None = None
    wifi_ssid: str | None = None
    internet_test: InternetTest
    projector_reachable: str | None = None
    projector_model: str | None = None
    connection_mode: str
    pjlink_supported: bool
    diagnosis_headline: str | None = None
    diagnosis_next_step: str | None = None
    fault_since: datetime | None = None
    fault_since_min: int | None = None
    map_pos: MapPos


class RoomCreate(Schema):
    id: str = Field(pattern=r"^[A-Z]{1,3}\d{1,3}$")
    name: str | None = None
    building_id: str
    floor: int = 0
    map_pos: MapPos = MapPos(x=10, y=10, w=30, h=30)
    projector_model: str | None = None
    connection_mode: Literal["Ethernet", "Wi-Fi client"] = "Ethernet"
    pjlink_supported: bool = True
    wifi_ssid: str | None = None


class RoomUpdate(Schema):
    name: str | None = None
    building_id: str | None = None
    floor: int | None = None
    map_pos: MapPos | None = None
    projector_model: str | None = None
    connection_mode: Literal["Ethernet", "Wi-Fi client"] | None = None
    pjlink_supported: bool | None = None
    wifi_ssid: str | None = None
    is_active: bool | None = None


class RoomEventOut(Schema):
    id: int
    at: datetime
    kind: str
    title: str


class TimelineBlock(Schema):
    hour: int  # local hour 0..23
    start: datetime
    gateway: str
    internet: str
    projector: str
    session: str


class TeacherLink(Schema):
    room_id: str
    url: str
    token: str
