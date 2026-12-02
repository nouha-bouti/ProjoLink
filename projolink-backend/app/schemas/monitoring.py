from datetime import datetime
from typing import Literal

from app.schemas.common import Leds, Schema

CommandAction = Literal["restart_service", "retest_internet", "retest_projector", "reboot_gateway", "reconnect_mqtt"]


class AlertOut(Schema):
    id: int
    code: str
    room_id: str
    incident_id: int | None = None
    source: str
    title: str
    detail: str
    severity: str
    status: str
    opened_at: datetime
    duration_minutes: int
    assigned_to: str | None = None
    assigned_to_user_id: int | None = None
    notes: str
    leds_snapshot: Leds
    suggested_fix: str


class AlertUpdate(Schema):
    notes: str | None = None
    assigned_to_user_id: int | None = None


class TimelineItem(Schema):
    at: datetime
    label: str
    kind: str


class IncidentOut(Schema):
    id: int
    code: str
    room_id: str
    fault_type: str
    fault_label: str
    started_at: datetime
    detected_at: datetime
    detected_after_sec: int
    resolved_at: datetime | None = None
    recovered_after_min: int
    duration_min: int
    resolved_by: str  # user name, "Auto-recovered" or "Open"
    timeline: list[TimelineItem]


class CommandIn(Schema):
    rooms: list[str]
    action: CommandAction
    override_reason: str | None = None


class CommandTargetOut(Schema):
    room_id: str
    status: str
    detail: str | None = None
    acked_at: datetime | None = None


class CommandOut(Schema):
    id: int
    code: str
    rooms: list[str]
    action: str
    action_label: str
    issued_by: str
    issued_at: datetime
    status: str  # aggregate: sent | confirmed | failed
    override_used: bool
    detail: str | None = None
    targets: list[CommandTargetOut]


class AuditOut(Schema):
    id: int
    code: str
    who: str
    what: str
    room_id: str
    when: datetime
    result: str
    is_override: bool
    reason: str | None = None


class SettingsOut(Schema):
    heartbeat_timeout_sec: int
    internet_test_period_sec: int
    email_enabled: bool
    email_recipients: list[str]
    escalate_after_min: int
    broker_host: str
    broker_port: int
    broker_tls: bool
    theme_preference: str


class SettingsPatch(Schema):
    heartbeat_timeout_sec: int | None = None
    internet_test_period_sec: int | None = None
    email_enabled: bool | None = None
    email_recipients: list[str] | None = None
    escalate_after_min: int | None = None
    broker_host: str | None = None
    broker_port: int | None = None
    broker_tls: bool | None = None
    theme_preference: Literal["light", "dark", "auto"] | None = None


class TestResult(Schema):
    ok: bool
    detail: str


class FixFirstItem(Schema):
    room_id: str
    room_name: str
    building_name: str
    leds: Leds
    fault_since: datetime | None = None
    headline: str | None = None


class OverviewOut(Schema):
    rooms_total: int
    rooms_online: int
    rooms_awaiting_gateway: int
    rooms_with_faults: int
    sessions_live: int
    active_alerts: int
    avg_recovery_min: float | None = None
    fix_first: list[FixFirstItem]
    broker_online: bool


class StatsPoint(Schema):
    label: str
    start: datetime
    uptime_pct: float
    downtime_pct: float
    incidents: int


class StatsOut(Schema):
    range: str
    scope: str
    rooms: int
    uptime_pct: float
    internet_uptime_pct: float
    incidents: int
    interruptions: int
    interruptions_per_week: float
    mttr_min: float | None = None
    avg_detect_sec: float | None = None
    auto_recovered_pct: float | None = None
    series: list[StatsPoint]
    by_fault_type: dict[str, int]
    worst_rooms: list[dict]
    # Before vs After banner
    sessions: int = 0
    first_image_min: float | None = None        # measured (avg), None = no measurement yet
    first_try_pct: float | None = None          # measured
    baseline_first_image_min: float | None = None
    baseline_first_try_pct: float | None = None
    baseline_note: str | None = None


class TeacherRoomOut(Schema):
    room_id: str
    room_name: str
    building_name: str
    wifi_ssid: str | None = None
    leds: Leds
    status_text: str


class TeacherReportIn(Schema):
    message: str | None = None


class ClaimIn(Schema):
    mac: str
    room_id: str


class GatewayOut(Schema):
    id: int
    mac: str
    room_id: str | None = None
    firmware_version: str | None = None
    ip: str | None = None
    status: str
    first_seen_at: datetime
    last_seen_at: datetime | None = None


class CompatRunIn(Schema):
    target_label: str
    gateway_mac: str | None = None
    room_id: str | None = None
    checks: list[Literal["uplink", "port8883", "projnet", "pjlink"]] = ["uplink", "port8883", "projnet", "pjlink"]
    # Demo only ("Simulate blocked port" button): the simulator fails these checks. Real gateways ignore it.
    simulate_fail: list[str] = []


class CompatRunOut(Schema):
    id: int
    target_label: str
    gateway_mac: str | None = None
    room_id: str | None = None
    checks: list[str]
    status: str
    results: dict
    started_at: datetime
    finished_at: datetime | None = None