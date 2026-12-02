"""Connection loop of MqttService with an in-memory stand-in for aiomqtt (no broker needed)."""

import asyncio
import json
import sys
import types

from gateway.managers.command_manager import CommandManager
from gateway.managers.event_log import EventLog
from gateway.services.mqtt_service import MqttService


def make_fake_aiomqtt(script):
    """`script(client, connection_number)` feeds the inbound queue of each connection."""
    mod = types.ModuleType("aiomqtt")

    class MqttError(Exception):
        pass

    class Will:
        def __init__(self, topic, payload, qos=0, retain=False):
            self.topic, self.payload, self.qos, self.retain = topic, payload, qos, retain

    class Message:
        def __init__(self, topic, payload):
            self.topic, self.payload = topic, payload

    class Client:
        connections = []

        def __init__(self, **kwargs):
            self.kwargs = kwargs
            self.sent, self.subs = [], []
            self.inbox: asyncio.Queue = asyncio.Queue()

        async def __aenter__(self):
            Client.connections.append(self)
            script(self, len(Client.connections))
            return self

        async def __aexit__(self, *exc):
            return False

        async def subscribe(self, topic, qos=0):
            self.subs.append(topic)

        async def publish(self, topic, payload, qos=0, retain=False):
            self.sent.append((topic, payload, retain))

        @property
        def messages(self):
            async def gen():
                while True:
                    item = await self.inbox.get()
                    if isinstance(item, Exception):
                        raise item
                    yield Message(*item)
            return gen()

    mod.MqttError, mod.Will, mod.Client, mod.Message = MqttError, Will, Client, Message
    return mod


def test_connect_command_drop_and_reconnect(settings, health, fakes, tmp_path, monkeypatch):
    def script(client, n):
        if n == 1:
            client.inbox.put_nowait(("projolink/s12/cmd", json.dumps({"id": 9, "action": "retest_projector"}).encode()))
            asyncio.get_running_loop().call_later(0.2, client.inbox.put_nowait, fake.MqttError("broker went away"))

    fake = make_fake_aiomqtt(script)
    monkeypatch.setitem(sys.modules, "aiomqtt", fake)
    monkeypatch.setattr("gateway.services.mqtt_service.asyncio.sleep", _fast_sleep)

    svc = MqttService(settings, health, EventLog(tmp_path / "events.jsonl"), mac="a4:cf:12:00:00:01")
    svc.commands = CommandManager(settings, health, fakes["system"], fakes["network"], fakes["projector"])

    async def go():
        task = asyncio.create_task(svc.run())
        for _ in range(200):
            await _real_sleep(0.01)
            if len(fake.Client.connections) >= 2 and svc.connected:
                break
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)

    asyncio.run(go())
    first, second = fake.Client.connections[:2]
    will = first.kwargs["will"]
    assert (will.topic, will.payload, will.retain) == ("projolink/s12/availability", "offline", True)
    assert ("projolink/s12/availability", "online", True) in first.sent
    assert "projolink/s12/cmd" in first.subs
    acks = [json.loads(p) for t, p, _ in first.sent if t == "projolink/s12/cmd/ack"]
    assert acks and acks[0]["id"] == 9 and acks[0]["ok"]
    assert ("projolink/s12/availability", "online", True) in second.sent  # came back by itself
    kinds = [e["title"] for e in EventLog(tmp_path / "events.jsonl").recent()]
    assert "Broker connection lost" in kinds and kinds.count("Broker connected") == 2


_real_sleep = asyncio.sleep


async def _fast_sleep(delay, *args):
    await _real_sleep(min(delay, 0.01))
