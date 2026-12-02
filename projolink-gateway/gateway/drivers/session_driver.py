"""
Session driver: is a teacher presenting right now?

A session is "active" when at least one laptop holds an ESTABLISHED TCP connection to the
screen-receiver ports (Miracast/RTSP 7236, 7250 by default), read from /proc/net/tcp{,6}.
The bitrate is the receive rate of the classroom interface between two reads.

Note (TP1, "Impact direct"): an active receiver connection does not prove that the image is
visible on the wall; it only proves a laptop is streaming to the gateway.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from pathlib import Path

TCP_ESTABLISHED = "01"


@dataclass
class SessionReading:
    active: bool
    clients: int
    bitrate_kbps: int | None = None

    def payload(self) -> dict:
        out = {"active": self.active, "clients": self.clients}
        if self.bitrate_kbps is not None:
            out["bitrate_kbps"] = self.bitrate_kbps
        return out


def parse_proc_net_tcp(text: str, ports: set[int]) -> set[str]:
    """Remote addresses (hex) with an ESTABLISHED connection to one of `ports`."""
    peers: set[str] = set()
    for line in text.splitlines()[1:]:
        cols = line.split()
        if len(cols) < 4 or cols[3] != TCP_ESTABLISHED:
            continue
        local_port = int(cols[1].rsplit(":", 1)[1], 16)
        if local_port in ports:
            peers.add(cols[2].rsplit(":", 1)[0])
    return peers


class SessionDriver:
    def __init__(self, ports: list[int], iface: str = "wlan0", proc_root: str = "/proc", sys_root: str = "/sys"):
        self.ports = set(ports)
        self.iface = iface
        self.proc = Path(proc_root)
        self.sys = Path(sys_root)
        self._last_rx: tuple[float, int] | None = None

    def _rx_bytes(self) -> int | None:
        try:
            return int((self.sys / "class" / "net" / self.iface / "statistics" / "rx_bytes").read_text())
        except (OSError, ValueError):
            return None

    def _bitrate_kbps(self) -> int | None:
        rx, now = self._rx_bytes(), time.monotonic()
        if rx is None:
            return None
        previous, self._last_rx = self._last_rx, (now, rx)
        if previous is None or now <= previous[0] or rx < previous[1]:
            return None
        return int((rx - previous[1]) * 8 / 1000 / (now - previous[0]))

    def read(self) -> SessionReading:
        peers: set[str] = set()
        for name in ("tcp", "tcp6"):
            try:
                peers |= parse_proc_net_tcp((self.proc / "net" / name).read_text(), self.ports)
            except OSError:
                continue
        bitrate = self._bitrate_kbps()
        return SessionReading(active=bool(peers), clients=len(peers), bitrate_kbps=bitrate if peers else None)
