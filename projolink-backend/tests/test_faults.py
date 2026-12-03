from datetime import datetime, timedelta, timezone

from app.domain.faults import ALERT_TEMPLATES, FAULT_TYPE_BY_COMPONENT, FaultFactory
from app.models import Room, RoomState

T0 = datetime(2026, 12, 2, 14, 0, tzinfo=timezone.utc)


def test_every_component_has_a_template_and_a_fault_type():
    assert set(ALERT_TEMPLATES) == set(FAULT_TYPE_BY_COMPONENT) == {"gateway", "internet", "projector", "wifi"}


def test_incident_starts_with_two_timeline_lines():
    inc = FaultFactory.incident("S12", "projector", T0, T0 + timedelta(seconds=16))
    assert inc.fault_type == "projector_not_answering" and inc.resolution == "open"
    assert [t.kind for t in inc.timeline] == ["info", "fault"]
    assert inc.timeline[1].label == "Fault confirmed after 16 s · projector LED turned red"


def test_system_alert_uses_the_template():
    room = Room(id="S12", name="Room S12", building_id="S", floor=0)
    room.state = RoomState(room_id="S12", gateway_led="ok", internet_led="ok", projector_led="fault", session_led="idle")
    alert = FaultFactory.system_alert(room, "projector", incident_id=7, now=T0)
    assert (alert.title, alert.severity, alert.status, alert.incident_id) == ("Projector not answering", "critical", "active", 7)
    assert "S12" in alert.detail and "S12" in alert.suggested_fix
    assert alert.leds_snapshot["projector"] == "fault"


def test_teacher_report_alert_truncates_long_messages():
    alert = FaultFactory.teacher_report_alert("A01", "x" * 900, {"gateway": "ok"}, T0)
    assert alert.source == "teacher" and alert.severity == "critical"
    assert alert.detail.endswith("x" * 500)
    assert len(alert.detail) < 600
