"""
Network driver: campus uplink and Internet probes.

Uses TCP connects and DNS lookups instead of ICMP ping, so the service does not need root
or raw sockets. Linux-only details (/proc, /sys) degrade gracefully on other systems.
"""

from __future__ import annotations

import asyncio
import socket
import time
from dataclasses import dataclass
from pathlib import Path


@dataclass
class ProbeResult:
    ok: bool
    latency_ms: int | None = None
    detail: str = ""


@dataclass
class InternetReading:
    dns: str                     # "ok" | "timeout" | "error"
    latency_ms: int | None       # median TCP connect time to the targets
    loss: int                    # % of TCP targets that did not answer
    detail: str = ""

    @property
    def ok(self) -> bool:
        return self.dns == "ok" and self.loss < 100


def _split_target(target: str) -> tuple[str, int]:
    host, _, port = target.rpartition(":")
    return host, int(port)


class NetworkDriver:
    def __init__(self, timeout: float = 2.0, proc_root: str = "/proc", sys_root: str = "/sys"):
        self.timeout = timeout
        self.proc = Path(proc_root)
        self.sys = Path(sys_root)

    # ---- probes ----------------------------------------------------------------
    async def tcp_probe(self, host: str, port: int, timeout: float | None = None) -> ProbeResult:
        """Open then close a TCP connection; latency = time to connect."""
        t0 = time.perf_counter()
        try:
            _reader, writer = await asyncio.wait_for(asyncio.open_connection(host, port), timeout or self.timeout)
        except asyncio.TimeoutError:
            return ProbeResult(False, None, f"TCP {port} timed out on {host}")
        except OSError as exc:
            return ProbeResult(False, None, f"TCP {port} refused on {host} ({exc.strerror or exc})")
        latency = int((time.perf_counter() - t0) * 1000)
        writer.close()
        try:
            await writer.wait_closed()
        except OSError:
            pass
        return ProbeResult(True, latency, f"{latency} ms")

    async def dns_lookup(self, name: str) -> ProbeResult:
        loop = asyncio.get_running_loop()
        t0 = time.perf_counter()
        try:
            await asyncio.wait_for(loop.getaddrinfo(name, 443, type=socket.SOCK_STREAM), self.timeout)
        except asyncio.TimeoutError:
            return ProbeResult(False, None, f"DNS lookup timed out for {name}")
        except OSError as exc:
            return ProbeResult(False, None, f"DNS lookup failed for {name} ({exc})")
        return ProbeResult(True, int((time.perf_counter() - t0) * 1000), "DNS OK")

    async def internet_check(self, dns_name: str, targets: list[str]) -> InternetReading:
        """DNS + several TCP targets in parallel → the {p}/{room}/net payload."""
        dns, *probes = await asyncio.gather(
            self.dns_lookup(dns_name),
            *(self.tcp_probe(*_split_target(t)) for t in targets),
        )
        answered = sorted(p.latency_ms for p in probes if p.ok and p.latency_ms is not None)
        loss = round(100 * (len(probes) - len(answered)) / len(probes)) if probes else 100
        latency = answered[len(answered) // 2] if answered else None
        dns_state = "ok" if dns.ok else ("timeout" if "timed out" in dns.detail else "error")
        detail = dns.detail if not dns.ok else (f"Internet check passed ({latency} ms)" if answered else "No target answered")
        return InternetReading(dns=dns_state, latency_ms=latency, loss=loss, detail=detail)

    # ---- local facts -------------------------------------------------------------
    def default_gateway(self) -> str | None:
        """Default route from /proc/net/route (hex, little-endian)."""
        try:
            lines = (self.proc / "net" / "route").read_text().splitlines()[1:]
        except OSError:
            return None
        for line in lines:
            cols = line.split()
            if len(cols) > 2 and cols[1] == "00000000":
                return socket.inet_ntoa(bytes.fromhex(cols[2])[::-1])
        return None

    def local_ip(self) -> str | None:
        """IP used to reach the outside (no packet is actually sent)."""
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                s.connect(("10.255.255.255", 1))
                return s.getsockname()[0]
        except OSError:
            return None

    def mac_address(self, iface: str) -> str | None:
        try:
            return (self.sys / "class" / "net" / iface / "address").read_text().strip().lower()
        except OSError:
            return None

    def rx_bytes(self, iface: str) -> int | None:
        try:
            return int((self.sys / "class" / "net" / iface / "statistics" / "rx_bytes").read_text())
        except (OSError, ValueError):
            return None

    def link_up(self, iface: str) -> bool | None:
        try:
            return (self.sys / "class" / "net" / iface / "operstate").read_text().strip() == "up"
        except OSError:
            return None
