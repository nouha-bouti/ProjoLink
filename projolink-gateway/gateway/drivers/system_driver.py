"""
System driver: the Raspberry Pi itself (CPU temperature, uptime) and its services.

Sensor side : SoC temperature (/sys/class/thermal), uptime (/proc/uptime).
Actuator side: restart the screen-receiver service, reboot the box (through `sudo -n systemctl`,
               see systemd/projolink-gateway.sudoers).
"""

from __future__ import annotations

import asyncio
import shutil
from pathlib import Path


class SystemDriver:
    def __init__(self, sys_root: str = "/sys", proc_root: str = "/proc", dry_run: bool = False):
        self.sys = Path(sys_root)
        self.proc = Path(proc_root)
        self.dry_run = dry_run           # mock mode: never really reboot a laptop
        self.systemctl = shutil.which("systemctl")

    # ---- sensors -------------------------------------------------------------------
    def cpu_temp_c(self) -> float | None:
        try:
            return round(int((self.sys / "class" / "thermal" / "thermal_zone0" / "temp").read_text()) / 1000, 1)
        except (OSError, ValueError):
            return None

    def uptime_h(self) -> int | None:
        try:
            return int(float((self.proc / "uptime").read_text().split()[0]) // 3600)
        except (OSError, ValueError, IndexError):
            return None

    async def service_active(self, unit: str) -> bool | None:
        """True/False from `systemctl is-active`, None when systemd is not available."""
        if not self.systemctl or self.dry_run:
            return None
        code, _ = await self._exec(self.systemctl, "is-active", "--quiet", unit)
        return code == 0

    # ---- actuators -----------------------------------------------------------------
    async def restart_service(self, unit: str) -> tuple[bool, str]:
        if self.dry_run:
            return True, f"[mock] {unit} restarted"
        code, err = await self._exec("sudo", "-n", "systemctl", "restart", unit, timeout=30)
        return code == 0, (f"{unit} restarted" if code == 0 else f"restart failed: {err or code}")

    async def reboot(self) -> tuple[bool, str]:
        if self.dry_run:
            return True, "[mock] reboot skipped"
        code, err = await self._exec("sudo", "-n", "systemctl", "reboot", timeout=10)
        return code == 0, ("Rebooting (back in ~20 s)" if code == 0 else f"reboot refused: {err or code}")

    @staticmethod
    async def _exec(*args: str, timeout: float = 5) -> tuple[int, str]:
        try:
            proc = await asyncio.create_subprocess_exec(
                *args, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE)
            _, err = await asyncio.wait_for(proc.communicate(), timeout)
        except FileNotFoundError:
            return 127, f"{args[0]} not found"
        except asyncio.TimeoutError:
            return 124, "timed out"
        return proc.returncode or 0, err.decode(errors="replace").strip()
