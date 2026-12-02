"""
Command manager: runs the remote commands sent from the console (Commands tab) and the
compatibility checks of the install wizard.

    retest_projector   PJLink check now
    retest_internet    Internet check now
    restart_service    restart the screen-receiver service   (destructive)
    reboot_gateway     reboot the box                        (destructive)
    reconnect_mqtt     drop and re-open the broker connection

TP1 rule: a restart must never cut a presentation. The backend already asks for an override
reason when a session is live; the gateway checks again with its own, fresher view of the
session and refuses unless the command carries "override": true.
"""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from typing import Awaitable, Callable

from gateway.config import Settings
from gateway.drivers.network_driver import NetworkDriver
from gateway.drivers.projector_driver import ProjectorDriver
from gateway.drivers.system_driver import SystemDriver
from gateway.managers.health_manager import HealthManager

log = logging.getLogger("projolink.manager.command")

DESTRUCTIVE = {"restart_service", "reboot_gateway"}


@dataclass
class CommandResult:
    ok: bool
    detail: str
    # Work to run *after* the ack is published (a reboot must not swallow its own ack).
    followup: Callable[[], Awaitable] | None = None


class CommandManager:
    def __init__(self, settings: Settings, health: HealthManager, system: SystemDriver,
                 network: NetworkDriver, projector: ProjectorDriver,
                 reconnect_mqtt: Callable[[], Awaitable[None]] | None = None):
        self.s = settings
        self.health, self.system, self.network, self.projector = health, system, network, projector
        self.reconnect_mqtt = reconnect_mqtt

    async def execute(self, command: dict) -> CommandResult:
        action = str(command.get("action", ""))
        if action in DESTRUCTIVE and self.health.presenting and not command.get("override"):
            log.warning("Refused %s: a presentation is in progress", action)
            return CommandResult(False, "Refused by gateway: presentation in progress (no override)")
        handler = getattr(self, f"_do_{action}", None)
        if handler is None:
            return CommandResult(False, f"Unknown action {action!r}")
        try:
            result = await handler()
        except Exception as exc:  # noqa: BLE001
            log.exception("Command %s failed", action)
            return CommandResult(False, f"{action} crashed: {exc}")
        log.info("Command %s -> %s (%s)", action, "OK" if result.ok else "FAIL", result.detail)
        return result

    # ---- actions -------------------------------------------------------------------
    async def _do_retest_projector(self) -> CommandResult:
        r = await self.health.check_projector()
        return CommandResult(r.ok, r.detail)

    async def _do_retest_internet(self) -> CommandResult:
        r = await self.health.check_internet()
        return CommandResult(r.ok, r.detail if not r.ok else f"Internet check passed ({r.latency_ms} ms)")

    async def _do_restart_service(self) -> CommandResult:
        loop = asyncio.get_running_loop()
        t0 = loop.time()
        ok, detail = await self.system.restart_service(self.s.CAST_SERVICE)
        if ok:
            detail = f"{self.s.CAST_SERVICE} restarted in {loop.time() - t0:.1f} s"
        return CommandResult(ok, detail)

    async def _do_reboot_gateway(self) -> CommandResult:
        async def reboot() -> None:
            await asyncio.sleep(1)  # let the ack leave the box
            ok, detail = await self.system.reboot()
            if not ok:
                log.error("Reboot failed: %s", detail)

        return CommandResult(True, "Rebooting (back in ~20 s)", followup=reboot)

    async def _do_reconnect_mqtt(self) -> CommandResult:
        if self.reconnect_mqtt is None:
            return CommandResult(False, "MQTT reconnect not available")
        return CommandResult(True, "Reconnecting to the broker", followup=self.reconnect_mqtt)

    # ---- install wizard compatibility checks --------------------------------------
    async def run_checks(self, checks: list[str]) -> dict[str, dict]:
        """Answers {p}/provision/{mac}/check with {"uplink": {"status": "pass", "detail": "16 ms"}, ...}."""
        results: dict[str, dict] = {}
        for check in checks:
            if check == "uplink":
                r = await self.network.internet_check(self.s.INTERNET_DNS_NAME, self.s.INTERNET_TCP_TARGETS)
                results[check] = _res(r.ok, f"{r.latency_ms} ms" if r.ok else r.detail)
            elif check == "port8883":
                r = await self.network.tcp_probe(self.s.MQTT_HOST, 8883)
                results[check] = _res(r.ok, r.detail if r.ok else "TCP 8883 blocked or broker not listening")
            elif check == "projnet":
                r = await self.network.tcp_probe(self.s.PROJECTOR_HOST, self.s.PROJECTOR_PJLINK_PORT)
                results[check] = _res(r.ok, r.detail)
            elif check == "pjlink":
                p = await self.projector.read()
                results[check] = _res(p.ok, p.detail)
            else:
                results[check] = _res(False, f"Unknown check {check!r}")
        return results


def _res(ok: bool, detail: str) -> dict:
    return {"status": "pass" if ok else "fail", "detail": detail}
