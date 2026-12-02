"""
Wi-Fi driver: signal (RSSI), channel, SSID and retry counter of the classroom Wi-Fi.

Works in both modes the gateway can run in:
  * AP mode (the Pi hosts the classroom network with hostapd): RSSI = average signal of the
    connected stations, retries = sum of their "tx retries" (`iw dev wlan0 station dump`).
  * client mode: RSSI from `iw dev wlan0 link`, retries from /proc/net/wireless.

The parsers are plain functions so they can be unit-tested with captured command output.
"""

from __future__ import annotations

import asyncio
import re
import shutil
from dataclasses import dataclass
from pathlib import Path


@dataclass
class WifiReading:
    available: bool
    mode: str | None = None          # "AP" | "managed" | None
    ssid: str | None = None
    channel: int | None = None
    rssi: int | None = None          # dBm
    retries: int | None = None       # cumulative counter
    stations: int = 0


def parse_iw_info(text: str) -> dict:
    out: dict = {}
    if m := re.search(r"^\s*ssid (.+)$", text, re.M):
        out["ssid"] = m.group(1).strip()
    if m := re.search(r"^\s*type (\w+)", text, re.M):
        out["mode"] = m.group(1)
    if m := re.search(r"^\s*channel (\d+)", text, re.M):
        out["channel"] = int(m.group(1))
    return out


def parse_iw_link(text: str) -> dict:
    out: dict = {}
    if m := re.search(r"SSID: (.+)", text):
        out["ssid"] = m.group(1).strip()
    if m := re.search(r"signal: (-?\d+) dBm", text):
        out["rssi"] = int(m.group(1))
    return out


def parse_station_dump(text: str) -> dict:
    signals = [int(s) for s in re.findall(r"^\s*signal:\s*(-?\d+)", text, re.M)]
    retries = [int(r) for r in re.findall(r"^\s*tx retries:\s*(\d+)", text, re.M)]
    return {
        "stations": len(re.findall(r"^Station ", text, re.M)),
        "rssi": round(sum(signals) / len(signals)) if signals else None,
        "retries": sum(retries) if retries else None,
    }


def parse_proc_wireless(text: str, iface: str) -> dict:
    for line in text.splitlines():
        if line.strip().startswith(f"{iface}:"):
            cols = line.split(":", 1)[1].split()
            # status link level noise nwid crypt frag retry misc beacon
            level = float(cols[2].rstrip("."))
            return {"rssi": int(level) if level < 0 else None, "retries": int(cols[7])}
    return {}


class WifiDriver:
    def __init__(self, iface: str = "wlan0", proc_root: str = "/proc"):
        self.iface = iface
        self.proc = Path(proc_root)
        self.iw = shutil.which("iw")

    async def _run(self, *args: str) -> str:
        if not self.iw:
            return ""
        try:
            proc = await asyncio.create_subprocess_exec(
                self.iw, *args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
            out, _ = await asyncio.wait_for(proc.communicate(), 3)
        except (OSError, asyncio.TimeoutError):
            return ""
        return out.decode(errors="replace")

    async def read(self) -> WifiReading:
        info = parse_iw_info(await self._run("dev", self.iface, "info"))
        if not info and not (self.proc / "net" / "wireless").exists():
            return WifiReading(available=False)
        reading = WifiReading(available=True, mode=info.get("mode"), ssid=info.get("ssid"), channel=info.get("channel"))
        if reading.mode == "AP":
            dump = parse_station_dump(await self._run("dev", self.iface, "station", "dump"))
            reading.rssi, reading.retries, reading.stations = dump["rssi"], dump["retries"], dump["stations"]
        else:
            link = parse_iw_link(await self._run("dev", self.iface, "link"))
            reading.ssid = reading.ssid or link.get("ssid")
            reading.rssi = link.get("rssi")
            try:
                proc = parse_proc_wireless((self.proc / "net" / "wireless").read_text(), self.iface)
            except OSError:
                proc = {}
            reading.rssi = reading.rssi if reading.rssi is not None else proc.get("rssi")
            reading.retries = proc.get("retries")
        return reading
