import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))

from gateway.config import Settings  # noqa: E402
from gateway.drivers.network_driver import InternetReading  # noqa: E402
from gateway.drivers.projector_driver import ProjectorReading  # noqa: E402
from gateway.drivers.session_driver import SessionReading  # noqa: E402
from gateway.drivers.wifi_driver import WifiReading  # noqa: E402
from gateway.managers.health_manager import HealthManager  # noqa: E402


class FakeNetwork:
    def __init__(self):
        self.internet_ok = True

    async def internet_check(self, dns_name, targets):
        if self.internet_ok:
            return InternetReading("ok", 18, 0, "Internet check passed (18 ms)")
        return InternetReading("timeout", None, 100, f"DNS lookup timed out for {dns_name}")

    async def tcp_probe(self, host, port, timeout=None):
        from gateway.drivers.network_driver import ProbeResult
        return ProbeResult(port != 8883, 5 if port != 8883 else None, "5 ms" if port != 8883 else "blocked")

    def local_ip(self):
        return "10.42.14.8"

    def mac_address(self, iface):
        return "a4:cf:12:00:00:01"


class FakeProjector:
    def __init__(self):
        self.ok = True

    async def read(self):
        if self.ok:
            return ProjectorReading(True, "ok", 12, "on", "HDMI1", 1284, detail="PJLink reply OK (12 ms)")
        return ProjectorReading(False, "timeout", detail="No reply on PJLink (port 4352)")


class FakeSession:
    def __init__(self):
        self.active = False

    def read(self):
        return SessionReading(self.active, 1 if self.active else 0, 4800 if self.active else None)


class FakeWifi:
    def __init__(self):
        self.retries = 0

    async def read(self):
        return WifiReading(True, "AP", "Campus-Proj-S12", 36, -51, self.retries, 1)


class FakeSystem:
    def __init__(self):
        self.cast = True
        self.reboots = 0
        self.restarts = 0

    def cpu_temp_c(self):
        return 44.2

    def uptime_h(self):
        return 312

    async def service_active(self, unit):
        return self.cast

    async def restart_service(self, unit):
        self.restarts += 1
        return True, f"{unit} restarted"

    async def reboot(self):
        self.reboots += 1
        return True, "Rebooting"


@pytest.fixture
def settings(tmp_path):
    return Settings(ROOM_ID="S12", STATE_DIR=str(tmp_path), FAULT_CONFIRM_COUNT=2)


@pytest.fixture
def fakes():
    return {"network": FakeNetwork(), "wifi": FakeWifi(), "projector": FakeProjector(),
            "session": FakeSession(), "system": FakeSystem()}


@pytest.fixture
def health(settings, fakes):
    return HealthManager(settings, **fakes)
