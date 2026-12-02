import asyncio
import json

from gateway.managers.command_manager import CommandManager
from gateway.managers.event_log import EventLog
from gateway.services.mqtt_service import MqttService


class FakeClient:
    def __init__(self):
        self.sent: list[tuple[str, object, bool]] = []

    async def publish(self, topic, payload, qos=0, retain=False):
        self.sent.append((topic, json.loads(payload) if payload.startswith("{") else payload, retain))

    def topics(self):
        return [t for t, *_ in self.sent]


def _service(settings, health, fakes, tmp_path):
    svc = MqttService(settings, health, EventLog(tmp_path / "events.jsonl"), mac="a4:cf:12:00:00:01")
    svc.commands = CommandManager(settings, health, fakes["system"], fakes["network"], fakes["projector"],
                                  reconnect_mqtt=svc.request_reconnect)
    svc.client, svc.connected = FakeClient(), True
    return svc


def test_command_is_acked(settings, health, fakes, tmp_path):
    async def go():
        svc = _service(settings, health, fakes, tmp_path)
        await svc.on_message("projolink/s12/cmd", json.dumps({"id": 42, "action": "retest_internet"}).encode())
        await asyncio.gather(*svc._tasks)
        return svc.client.sent

    sent = asyncio.run(go())
    acks = [p for t, p, _ in sent if t == "projolink/s12/cmd/ack"]
    assert acks == [{"id": 42, "ok": True, "detail": "Internet check passed (18 ms)"}]
    assert ("projolink/s12/net" in [t for t, *_ in sent])
    status = [(p, r) for t, p, r in sent if t == "projolink/s12/status"]
    assert status and status[-1][1] is True  # status is retained


def test_fire_and_forget_command_has_no_ack(settings, health, fakes, tmp_path):
    async def go():
        svc = _service(settings, health, fakes, tmp_path)
        await svc.on_message("projolink/s12/cmd", b'{"id": 0, "action": "retest_projector"}')
        await asyncio.gather(*svc._tasks)
        return svc.client.topics()

    assert "projolink/s12/cmd/ack" not in asyncio.run(go())


def test_config_from_backend(settings, health, fakes, tmp_path):
    svc = _service(settings, health, fakes, tmp_path)
    asyncio.run(svc.on_message("projolink/config", b'{"heartbeat_timeout_sec": 15, "internet_test_period_sec": 120}'))
    assert settings.INTERNET_TEST_PERIOD_SEC == 120 and settings.HEARTBEAT_SEC == 5


def test_provisioning_assign_and_check(settings, health, fakes, tmp_path):
    settings.ROOM_ID = ""

    async def go():
        svc = _service(settings, health, fakes, tmp_path)
        assert svc.provisioning and "projolink/provision/a4:cf:12:00:00:01/assign" in svc.subscriptions()
        await svc.on_message("projolink/provision/a4:cf:12:00:00:01/check", b'{"run_id": 7, "checks": ["uplink", "pjlink"]}')
        await asyncio.gather(*svc._tasks)
        await svc.on_message("projolink/provision/a4:cf:12:00:00:01/assign", b'{"room_id": "S18"}')
        return svc

    svc = asyncio.run(go())
    result = [p for t, p, _ in svc.client.sent if t.endswith("/check/result")][0]
    assert result["run_id"] == 7 and result["results"]["uplink"]["status"] == "pass"
    assert svc.room == "s18" and (tmp_path / "room_id").read_text().strip() == "s18"
    assert svc._reconnect.is_set()  # reconnect so the Last Will uses the room topic
    assert "projolink/s18/cmd" in svc.subscriptions()


def test_health_readings_are_published(settings, health, fakes, tmp_path):
    async def go():
        svc = _service(settings, health, fakes, tmp_path)
        await health.check_projector()
        return svc.client.sent

    sent = asyncio.run(go())
    proj = [p for t, p, _ in sent if t == "projolink/s12/projector"][0]
    assert proj == {"pjlink": "ok", "latency_ms": 12, "power": "on", "input": "HDMI1", "lamp_h": 1284}


def test_nothing_published_while_offline(settings, health, fakes, tmp_path):
    svc = _service(settings, health, fakes, tmp_path)
    svc.connected = False
    assert asyncio.run(svc.publish("projolink/s12/status", {"gw": "ok"})) is False
