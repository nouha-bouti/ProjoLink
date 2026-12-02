import asyncio
import socket

from fake_projector import FakeProjector, serve
from gateway.drivers.projector_driver import ProjectorDriver, decode_erst, decode_input


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


async def _read_with(projector: FakeProjector, password: str = "", mode: str = "pjlink"):
    port = _free_port()
    server = await serve("127.0.0.1", port, projector)
    async with server:
        return await ProjectorDriver("127.0.0.1", port, password, mode, timeout=2).read()


def test_pjlink_without_password():
    r = asyncio.run(_read_with(FakeProjector()))
    assert r.ok and r.power == "on" and r.input == "HDMI1" and r.lamp_h == 1284
    assert r.payload()["pjlink"] == "ok"


def test_pjlink_with_password():
    r = asyncio.run(_read_with(FakeProjector(password="secret"), password="secret"))
    assert r.ok and r.power == "on"


def test_pjlink_wrong_password():
    r = asyncio.run(_read_with(FakeProjector(password="secret"), password="wrong"))
    assert not r.ok and r.pjlink == "auth_error"


def test_pjlink_standby_skips_input():
    r = asyncio.run(_read_with(FakeProjector(power="0")))
    assert r.ok and r.power == "standby" and r.input is None


def test_projector_unreachable():
    r = asyncio.run(ProjectorDriver("127.0.0.1", _free_port(), timeout=1).read())
    assert not r.ok and r.payload()["pjlink"] == "timeout"


def test_tcp_mode():
    r = asyncio.run(_read_with(FakeProjector(), mode="tcp"))
    assert r.ok and r.pjlink == "n/a"


def test_power_control():
    async def go():
        port = _free_port()
        fake = FakeProjector(power="0")
        server = await serve("127.0.0.1", port, fake)
        async with server:
            reply = await ProjectorDriver("127.0.0.1", port).set_power(True)
        return reply, fake.power

    assert asyncio.run(go()) == ("OK", "1")


def test_decoders():
    assert decode_input("31") == "HDMI1"
    assert decode_input("12") == "RGB2"
    assert decode_erst("000000") == {}
    assert decode_erst("020001") == {"lamp": "error", "other": "warning"}
