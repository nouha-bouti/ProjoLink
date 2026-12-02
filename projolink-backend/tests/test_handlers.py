from datetime import datetime, timezone

from app.models import Gateway, Room, RoomState
from app.mqtt.handlers import HANDLERS, handler_for

NOW = datetime(2026, 12, 2, 14, 0, tzinfo=timezone.utc)


def room() -> Room:
    r = Room(id="B04", name="Room B04", building_id="B", floor=0)
    r.state = RoomState(room_id="B04", last_payload={}, gateway_led="ok", internet_led="ok",
                        projector_led="ok", session_led="idle", wifi_status="ok")
    r.gateway = None
    return r


def test_registry_has_one_handler_per_message_type():
    assert set(HANDLERS) == {"heartbeat", "status", "net", "projector", "session"}
    assert handler_for("availability") is None


def test_status_gives_led_changes_in_order():
    changes = handler_for("status").apply(room(), {"gw": "ok", "inet": "fault", "proj": "ok", "sess": "active"}, NOW)
    assert list(changes.items()) == [("internet", "fault"), ("projector", "ok"), ("session", "active")]


def test_status_ignores_unknown_values():
    assert handler_for("status").apply(room(), {"inet": "maybe"}, NOW) == {}


def test_net_dns_timeout_is_an_internet_fault():
    r = room()
    assert handler_for("net").apply(r, {"dns": "timeout", "loss": 100}, NOW) == {"internet": "fault"}
    assert r.state.internet_error == "DNS timeout"
    assert r.state.internet_ok is False


def test_net_packet_loss_message():
    r = room()
    handler_for("net").apply(r, {"dns": "ok", "loss": 100}, NOW)
    assert r.state.internet_error == "Packet loss 100%"


def test_projector_ok_records_power_and_input():
    r = room()
    assert handler_for("projector").apply(r, {"pjlink": "ok", "power": "on", "input": "HDMI1"}, NOW) == {"projector": "ok"}
    assert r.state.projector_detail == "PJLink OK · power on · input HDMI1"


def test_projector_timeout():
    assert handler_for("projector").apply(room(), {"pjlink": "timeout"}, NOW) == {"projector": "fault"}


def test_session():
    assert handler_for("session").apply(room(), {"active": True}, NOW) == {"session": "active"}
    assert handler_for("session").apply(room(), {}, NOW) == {"session": "idle"}


def test_heartbeat_updates_telemetry_and_firmware():
    r = room()
    r.gateway = Gateway(mac="a4:cf:12:00:00:01", status="claimed", firmware_version="2.4.0")
    changes = handler_for("heartbeat").apply(r, {"rssi": -61, "ch": 11, "latency_ms": 22, "ver": "2.4.1"}, NOW)
    assert changes == {}
    assert (r.state.wifi_signal_dbm, r.state.wifi_channel, r.state.latency_ms) == (-61, 11, 22)
    assert r.gateway.firmware_version == "2.4.1" and r.gateway.firmware_updated_at == NOW
