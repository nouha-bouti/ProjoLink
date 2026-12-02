"""
Health manager: reads the sensor drivers on a schedule and keeps one clear state per
component (TP1 objective 4: distinct states, not just "it does not work").

    gateway    ok | fault    broker connection (set by the MQTT service)
    internet   ok | fault    DNS + TCP probes through the campus uplink
    projector  ok | fault    PJLink (or TCP reachability) on the classroom network
    session    active | idle | fault   teacher connected to the receiver / receiver service down
    wifi       ok | interference       retry spike on the classroom Wi-Fi

A fault is confirmed only after FAULT_CONFIRM_COUNT failed checks in a row (avoids a red LED
for one lost packet); recovery is immediate. The manager does not know about MQTT or LEDs:
it calls its listeners, and the app wires them to the Light manager, the MQTT service and
the local event log.
"""

from __future__ import annotations

import asyncio
import inspect
import logging
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Awaitable, Callable

from gateway.config import FIRMWARE_VERSION, Settings
from gateway.drivers.network_driver import InternetReading, NetworkDriver
from gateway.drivers.projector_driver import ProjectorDriver, ProjectorReading
from gateway.drivers.session_driver import SessionDriver, SessionReading
from gateway.drivers.system_driver import SystemDriver
from gateway.drivers.wifi_driver import WifiDriver, WifiReading

log = logging.getLogger("projolink.manager.health")

Listener = Callable[[str, dict], Awaitable[None] | None]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@dataclass
class Component:
    name: str
    state: str = "unknown"
    since: str | None = None          # when the current state started (ISO, UTC)
    failures: int = 0
    detail: str = ""
    history: list[tuple[str, str]] = field(default_factory=list)

    def update(self, ok: bool, *, ok_state: str, bad_state: str, confirm: int, detail: str = "") -> bool:
        """Feed one check result. Returns True when the confirmed state changed."""
        self.detail = detail
        if ok:
            self.failures = 0
            target = ok_state
        else:
            self.failures += 1
            if self.failures < confirm:
                return False  # not confirmed yet: keep showing the previous state
            target = bad_state
        if target == self.state:
            return False
        self.state, self.since = target, now_iso()
        self.history = (self.history + [(self.since, target)])[-20:]
        return True


class HealthManager:
    def __init__(self, settings: Settings, *, network: NetworkDriver, wifi: WifiDriver,
                 projector: ProjectorDriver, session: SessionDriver, system: SystemDriver):
        self.s = settings
        self.network, self.wifi, self.projector, self.session, self.system = network, wifi, projector, session, system
        self.components = {n: Component(n) for n in ("gateway", "internet", "projector", "session", "wifi")}
        self._listeners: list[Listener] = []
        self._last_retries: int | None = None
        self.last: dict[str, dict] = {}    # last payload per MQTT kind
        self.cast_running: bool | None = None
        self.wifi_reading: WifiReading | None = None

    # ---- listeners -----------------------------------------------------------------
    def subscribe(self, listener: Listener) -> None:
        self._listeners.append(listener)

    async def _emit(self, event: str, data: dict) -> None:
        for listener in self._listeners:
            try:
                result = listener(event, data)
                if inspect.isawaitable(result):
                    await result
            except Exception:  # noqa: BLE001 - one bad listener must not stop monitoring
                log.exception("Listener failed on %s", event)

    async def _set(self, name: str, ok: bool, ok_state: str, bad_state: str, detail: str = "",
                   confirm: int | None = None) -> None:
        comp = self.components[name]
        old = comp.state
        if comp.update(ok, ok_state=ok_state, bad_state=bad_state,
                       confirm=self.s.FAULT_CONFIRM_COUNT if confirm is None else confirm, detail=detail):
            log.info("%s: %s -> %s %s", name, old, comp.state, f"({detail})" if detail else "")
            await self._emit("state", {"component": name, "old": old, "new": comp.state,
                                       "since": comp.since, "detail": detail})

    # ---- state accessors -----------------------------------------------------------
    def state(self, name: str) -> str:
        return self.components[name].state

    @property
    def presenting(self) -> bool:
        return self.state("session") == "active"

    def led_states(self) -> dict[str, str]:
        return {n: self.components[n].state for n in ("gateway", "internet", "projector", "session")}

    # ---- checks (each one = one sensor read) --------------------------------------
    async def set_gateway(self, connected: bool, detail: str = "") -> None:
        await self._set("gateway", connected, "ok", "fault", detail, confirm=1)

    async def check_internet(self) -> InternetReading:
        r = await self.network.internet_check(self.s.INTERNET_DNS_NAME, self.s.INTERNET_TCP_TARGETS)
        payload = {"dns": r.dns, "loss": r.loss}
        if r.latency_ms is not None:
            payload["latency_ms"] = r.latency_ms
        if self.wifi_ssid:
            payload["ssid"] = self.wifi_ssid
        self.last["net"] = payload
        await self._set("internet", r.ok, "ok", "fault", r.detail)
        await self._emit("reading", {"kind": "net", "payload": payload})
        return r

    async def check_projector(self) -> ProjectorReading:
        r = await self.projector.read()
        self.last["projector"] = r.payload()
        await self._set("projector", r.ok, "ok", "fault", r.detail)
        await self._emit("reading", {"kind": "projector", "payload": r.payload()})
        return r

    async def check_session(self) -> SessionReading:
        r = self.session.read()
        self.cast_running = await self.system.service_active(self.s.CAST_SERVICE)
        if self.cast_running is False:
            # Receiver software is down: nobody can present. Red LED locally, "idle" for the backend.
            await self._set("session", False, "idle", "fault", f"{self.s.CAST_SERVICE} is not running", confirm=1)
        else:
            await self._set("session", True, "active" if r.active else "idle", "fault", confirm=1)
        previous = self.last.get("session", {})
        self.last["session"] = r.payload()
        if previous.get("active") != r.active or previous.get("clients") != r.clients:
            await self._emit("reading", {"kind": "session", "payload": r.payload()})
        return r

    async def check_wifi(self) -> WifiReading:
        r = await self.wifi.read()
        self.wifi_reading = r
        if r.available and r.retries is not None:
            spike = self._last_retries is not None and r.retries - self._last_retries > self.s.WIFI_RETRY_SPIKE
            self._last_retries = r.retries
            await self._set("wifi", not spike, "ok", "interference", "retry spike" if spike else "")
        return r

    @property
    def wifi_ssid(self) -> str | None:
        return self.wifi_reading.ssid if self.wifi_reading else None

    # ---- MQTT payloads -------------------------------------------------------------
    def heartbeat_payload(self) -> dict:
        r = self.wifi_reading
        out = {"ver": FIRMWARE_VERSION, "uptime_h": self.system.uptime_h(), "temp_c": self.system.cpu_temp_c(),
               "ip": self.network.local_ip()}
        if r and r.available:
            out.update({"rssi": r.rssi, "ch": r.channel})
        latency = self.last.get("net", {}).get("latency_ms")
        if latency is not None:
            out["latency_ms"] = latency
        return {k: v for k, v in out.items() if v is not None}

    def status_payload(self) -> dict:
        sess = self.state("session")
        out = {
            "gw": "ok",
            "inet": self.state("internet") if self.state("internet") in ("ok", "fault") else None,
            "proj": self.state("projector") if self.state("projector") in ("ok", "fault") else None,
            "sess": "active" if sess == "active" else "idle",
            "wifi": self.state("wifi") if self.state("wifi") in ("ok", "interference") else None,
        }
        if sess == "fault":
            out["cast"] = "down"
        faults = [self.components[c].since for c in ("internet", "projector") if self.state(c) == "fault"]
        if faults:
            out["since"] = min(f for f in faults if f)
        return {k: v for k, v in out.items() if v is not None}

    # ---- scheduler -----------------------------------------------------------------
    async def run(self) -> None:
        """Runs every check at its own period until cancelled."""

        async def every(period_getter: Callable[[], float], check: Callable[[], Awaitable]) -> None:
            while True:
                try:
                    await check()
                except asyncio.CancelledError:
                    raise
                except Exception:  # noqa: BLE001
                    log.exception("Check %s crashed", getattr(check, "__name__", check))
                await asyncio.sleep(max(1.0, period_getter()))

        await asyncio.gather(
            every(lambda: self.s.HEARTBEAT_SEC, self.check_wifi),
            every(lambda: min(5, self.s.HEARTBEAT_SEC), self.check_session),
            every(lambda: self.s.INTERNET_TEST_PERIOD_SEC, self.check_internet),
            every(lambda: self.s.PROJECTOR_TEST_PERIOD_SEC, self.check_projector),
        )
