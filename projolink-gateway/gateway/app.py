"""
Wires the three layers together (same picture as the course "Architecture génie-logicielle"):

    Services   MqttService ─────────────┐
                    │                   │ commands
    Managers   HealthManager   LightManager   CommandManager   EventLog
                    │               │              │
    Drivers    Network · Wifi ·   LedDriver    System · Projector
               Projector · Session · System
                    │               │
    Hardware   uplink, Wi-Fi,     8 LEDs on GPIO (TP3b HAT)
               projector (PJLink)
"""

from __future__ import annotations

import asyncio
import logging
import time
import uuid

from gateway.config import Settings
from gateway.drivers import LedDriver, NetworkDriver, ProjectorDriver, SessionDriver, SystemDriver, WifiDriver
from gateway.managers import CommandManager, EventLog, HealthManager, LightManager
from gateway.services import MqttService

log = logging.getLogger("projolink.app")


def _fallback_mac() -> str:
    node = uuid.getnode()
    return ":".join(f"{(node >> s) & 0xff:02x}" for s in range(40, -1, -8))


class GatewayApp:
    def __init__(self, settings: Settings, *, mock: bool = False):
        self.s = settings
        self.mock = mock

        # ---- drivers ---------------------------------------------------------------------
        self.leds = LedDriver("mock" if mock else settings.LED_BACKEND)
        self.network = NetworkDriver(timeout=settings.PROBE_TIMEOUT_SEC)
        self.wifi = WifiDriver(settings.NET_IFACE)
        self.projector = ProjectorDriver(settings.PROJECTOR_HOST, settings.PROJECTOR_PJLINK_PORT,
                                         settings.PROJECTOR_PJLINK_PASSWORD, settings.PROJECTOR_CHECK)
        self.session = SessionDriver(settings.CAST_PORTS, settings.NET_IFACE)
        self.system = SystemDriver(dry_run=mock)

        # ---- managers --------------------------------------------------------------------
        self.lights = LightManager(self.leds)
        self.events = EventLog(settings.state_dir / "events.jsonl")
        self.health = HealthManager(settings, network=self.network, wifi=self.wifi, projector=self.projector,
                                    session=self.session, system=self.system)

        # ---- services --------------------------------------------------------------------
        mac = (self.network.mac_address(settings.UPLINK_IFACE)
               or self.network.mac_address(settings.NET_IFACE) or _fallback_mac())
        self.mqtt = MqttService(settings, self.health, self.events, mac=mac, ip=self.network.local_ip())
        self.commands = CommandManager(settings, self.health, self.system, self.network, self.projector,
                                       reconnect_mqtt=self.mqtt.request_reconnect)
        self.mqtt.commands = self.commands
        self.mqtt.on_assigned = lambda room: self.lights.show("gateway", "ok")

        self.health.subscribe(self._on_health_event)

    async def _on_health_event(self, event: str, data: dict) -> None:
        if event != "state":
            return
        component, new = data["component"], data["new"]
        if component == "gateway" and new == "ok" and self.mqtt.provisioning:
            new = "waiting"  # connected, but not yet claimed by the install wizard
        self.lights.show(component, new)
        if component != "gateway":  # broker events are logged by the MQTT service itself
            self.events.add("state", f"{component}: {data['old']} -> {data['new']}", detail=data.get("detail", ""))

    async def watchdog(self) -> None:
        """Reboot after a long broker outage, but never during a presentation (TP1, objective 4)."""
        limit = self.s.WATCHDOG_REBOOT_AFTER_MIN * 60
        if limit <= 0:
            return
        warned = False
        while True:
            await asyncio.sleep(30)
            since = self.mqtt.disconnected_since
            if since is None or time.monotonic() - since < limit:
                warned = False
                continue
            if self.health.presenting:
                if not warned:
                    log.warning("Broker unreachable for %d min, reboot postponed: presentation in progress",
                                self.s.WATCHDOG_REBOOT_AFTER_MIN)
                    self.events.add("watchdog", "Reboot postponed (presentation in progress)")
                    warned = True
                continue
            self.events.add("watchdog", f"Broker unreachable for {self.s.WATCHDOG_REBOOT_AFTER_MIN} min, rebooting")
            ok, detail = await self.system.reboot()
            log.error("Watchdog reboot: %s", detail)
            self.mqtt.disconnected_since = time.monotonic()  # do not retry every 30 s if the reboot failed

    async def run(self) -> None:
        log.info("ProjoLink gateway starting (%s, LEDs: %s, room: %s)",
                 "mock" if self.mock else "hardware", self.leds.backend,
                 self.mqtt.room.upper() if self.mqtt.room else f"unassigned, MAC {self.mqtt.mac}")
        self.events.add("boot", "Gateway started")
        await self.lights.self_test()
        await self.health.set_gateway(False, "connecting")
        try:
            await asyncio.gather(self.health.run(), self.mqtt.run(), self.watchdog())
        finally:
            self.lights.shutdown()
            self.leds.close()
