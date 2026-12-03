"""
Projector driver: PJLink class 1 over TCP 4352 (sensor + actuator).

PJLink is the standard LAN protocol of classroom projectors (Epson, BenQ, Optoma, NEC...).

    gateway → projector   %1POWR ?\r            projector → gateway   %1POWR=1\r
    gateway → projector   %1INPT ?\r                                  %1INPT=31\r
    gateway → projector   %1LAMP ?\r                                  %1LAMP=1284 1\r
    gateway → projector   %1ERST ?\r                                  %1ERST=000000\r

On connect the projector greets with "PJLINK 0" (no password) or "PJLINK 1 <seed>"; with a
password, the first command is prefixed with md5(seed + password).

If the projector has no PJLink (TP1 objective 5 lists it as optional), use mode "tcp":
the driver then only checks that the projector answers on the classroom network.

Strategy pattern: the two ways of checking a projector are two classes (PJLinkCheck,
TcpReachabilityCheck) chosen once from PROJECTOR_CHECK; ProjectorDriver.read() just asks
the selected strategy. Another protocol (e.g. RS-232 over a USB adapter) = one new class.
"""

from __future__ import annotations

import asyncio
import hashlib
import time
from dataclasses import dataclass, field

POWER = {"0": "standby", "1": "on", "2": "cooling", "3": "warming"}
INPUT_TYPES = {"1": "RGB", "2": "VIDEO", "3": "HDMI", "4": "STORAGE", "5": "NETWORK"}  # 3 = digital (HDMI/DVI)
ERST_PARTS = ("fan", "lamp", "temperature", "cover", "filter", "other")
ERST_LEVEL = {"0": "ok", "1": "warning", "2": "error"}
ERRORS = {
    "ERR1": "undefined command", "ERR2": "out of parameter", "ERR3": "unavailable time",
    "ERR4": "projector failure", "ERRA": "authorization error",
}


class PJLinkError(Exception):
    pass


@dataclass
class ProjectorReading:
    reachable: bool
    pjlink: str                              # "ok" | "timeout" | "auth_error" | "error" | "n/a"
    latency_ms: int | None = None
    power: str | None = None
    input: str | None = None
    lamp_h: int | None = None
    errors: dict[str, str] = field(default_factory=dict)
    detail: str = ""

    @property
    def ok(self) -> bool:
        return self.reachable and self.pjlink in ("ok", "n/a")

    def payload(self) -> dict:
        """The {p}/{room}/projector MQTT payload expected by the backend."""
        if not self.ok:
            return {"pjlink": self.pjlink if self.pjlink != "ok" else "timeout", "detail": self.detail}
        out = {"pjlink": "ok", "latency_ms": self.latency_ms}
        for key in ("power", "input", "lamp_h"):
            if getattr(self, key) is not None:
                out[key] = getattr(self, key)
        if self.errors:
            out["errors"] = self.errors
        return out


def decode_input(value: str) -> str:
    if len(value) == 2 and value[0] in INPUT_TYPES:
        return f"{INPUT_TYPES[value[0]]}{value[1]}"
    return value


def decode_erst(value: str) -> dict[str, str]:
    return {part: ERST_LEVEL.get(ch, ch) for part, ch in zip(ERST_PARTS, value) if ch != "0"}


class PJLinkSession:
    """One TCP connection; several commands can be sent before closing it."""

    def __init__(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter, auth_prefix: str):
        self.reader, self.writer = reader, writer
        self._prefix = auth_prefix

    async def command(self, cmd: str, param: str = "?", timeout: float = 3.0) -> str:
        line = f"{self._prefix}%1{cmd} {param}\r"
        self._prefix = ""  # only the first command carries the digest
        self.writer.write(line.encode("ascii"))
        await self.writer.drain()
        raw = await asyncio.wait_for(self.reader.readuntil(b"\r"), timeout)
        reply = raw.decode("ascii", "replace").strip()
        if reply.startswith("PJLINK ERRA"):
            raise PJLinkError("authorization error")
        expected = f"%1{cmd}="
        if not reply.upper().startswith(expected):
            raise PJLinkError(f"unexpected reply {reply!r} to {cmd}")
        value = reply[len(expected):]
        if value in ERRORS:
            raise PJLinkError(f"{cmd}: {ERRORS[value]}")
        return value


class ProjectorDriver:
    def __init__(self, host: str, port: int = 4352, password: str = "", mode: str = "pjlink", timeout: float = 3.0):
        self.host, self.port, self.password, self.mode, self.timeout = host, port, password, mode, timeout
        self.check: ProjectorCheck = CHECKS["tcp"] if mode == "tcp" else CHECKS["pjlink"]

    async def _open(self) -> tuple[PJLinkSession, int]:
        t0 = time.perf_counter()
        reader, writer = await asyncio.wait_for(asyncio.open_connection(self.host, self.port), self.timeout)
        latency = int((time.perf_counter() - t0) * 1000)
        greeting = (await asyncio.wait_for(reader.readuntil(b"\r"), self.timeout)).decode("ascii", "replace").strip()
        if greeting.startswith("PJLINK ERRA"):
            writer.close()
            raise PJLinkError("authorization error")
        if greeting.startswith("PJLINK 1 "):
            if not self.password:
                writer.close()
                raise PJLinkError("authorization error (projector needs a PJLink password)")
            seed = greeting.split()[2]
            prefix = hashlib.md5((seed + self.password).encode()).hexdigest()
        elif greeting.startswith("PJLINK 0"):
            prefix = ""
        else:
            writer.close()
            raise PJLinkError(f"not a PJLink device (greeting {greeting!r})")
        return PJLinkSession(reader, writer, prefix), latency

    @staticmethod
    async def _close(session: PJLinkSession) -> None:
        session.writer.close()
        try:
            await session.writer.wait_closed()
        except OSError:
            pass

    async def read(self) -> ProjectorReading:
        return await self.check.read(self)

    # ---- actuator ------------------------------------------------------------------
    async def set_power(self, on: bool) -> str:
        if self.mode != "pjlink":
            raise PJLinkError("power control needs PJLink")
        session, _ = await self._open()
        try:
            return await session.command("POWR", "1" if on else "0")
        finally:
            await self._close(session)


# ---- check strategies ----------------------------------------------------------------------

class ProjectorCheck:
    """How the gateway decides whether the projector is OK."""

    async def read(self, driver: ProjectorDriver) -> ProjectorReading:
        raise NotImplementedError


class PJLinkCheck(ProjectorCheck):
    """Full PJLink query: power, input, lamp hours, error status."""

    async def read(self, driver: ProjectorDriver) -> ProjectorReading:
        try:
            session, latency = await driver._open()
        except (asyncio.TimeoutError, OSError):
            return ProjectorReading(False, "timeout", detail=f"No reply on PJLink (port {driver.port})")
        except asyncio.IncompleteReadError:
            return ProjectorReading(True, "error", detail="Projector closed the PJLink connection")
        except PJLinkError as exc:
            state = "auth_error" if "authorization" in str(exc) else "error"
            return ProjectorReading(True, state, detail=f"PJLink {exc}")

        reading = ProjectorReading(True, "ok", latency_ms=latency)
        try:
            reading.power = POWER.get(await session.command("POWR"), "unknown")
            if reading.power == "on":  # input/lamp queries answer ERR3 while in standby
                reading.input = decode_input(await session.command("INPT"))
            lamp = (await session.command("LAMP")).split()
            reading.lamp_h = int(lamp[0]) if lamp and lamp[0].isdigit() else None
            reading.errors = decode_erst(await session.command("ERST"))
            reading.detail = f"PJLink reply OK ({latency} ms)"
        except PJLinkError as exc:
            if "authorization" in str(exc):  # wrong password: the projector answers ERRA to the 1st command
                reading.pjlink, reading.detail = "auth_error", "PJLink authorization error (check the password)"
            else:
                # Some projectors reject optional queries (LAMP on laser models): keep what we have.
                reading.detail = f"PJLink reply OK ({latency} ms), partial: {exc}"
        except (asyncio.TimeoutError, asyncio.IncompleteReadError, OSError):
            reading.pjlink, reading.detail = "timeout", "PJLink connection dropped mid-query"
        finally:
            await driver._close(session)
        return reading


class TcpReachabilityCheck(ProjectorCheck):
    """Projector without PJLink: only check it answers on the classroom network."""

    async def read(self, driver: ProjectorDriver) -> ProjectorReading:
        t0 = time.perf_counter()
        try:
            _r, writer = await asyncio.wait_for(asyncio.open_connection(driver.host, driver.port), driver.timeout)
        except (asyncio.TimeoutError, OSError):
            return ProjectorReading(False, "timeout", detail=f"Projector {driver.host} not reachable on port {driver.port}")
        writer.close()
        latency = int((time.perf_counter() - t0) * 1000)
        return ProjectorReading(True, "n/a", latency_ms=latency, detail=f"Projector reachable ({latency} ms)")


CHECKS: dict[str, ProjectorCheck] = {"pjlink": PJLinkCheck(), "tcp": TcpReachabilityCheck()}
