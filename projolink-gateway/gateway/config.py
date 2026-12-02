"""
Gateway settings, read from environment variables or a `.env` file next to the code.

No extra dependency (no python-dotenv): the Raspberry Pi image stays small.
Every setting has a default so `python -m gateway --mock` runs on a laptop out of the box.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field, fields
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
FIRMWARE_VERSION = "2.5.0"


def _load_dotenv(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.is_file():
        return values
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        values[key.strip()] = value.strip().strip('"').strip("'")
    return values


def _to_bool(value: str) -> bool:
    return value.strip().lower() in {"1", "true", "yes", "on"}


@dataclass
class Settings:
    # --- Identity -----------------------------------------------------------
    # Empty ROOM_ID = provisioning mode: the box announces its MAC and waits for the
    # install wizard (Manage → Rooms) to assign it to a room.
    ROOM_ID: str = ""
    STATE_DIR: str = str(BASE_DIR / "var")      # assigned room + local event log live here

    # --- MQTT (same broker as the backend) ------------------------------------
    MQTT_HOST: str = "localhost"
    MQTT_PORT: int = 1883
    MQTT_TLS: bool = False
    MQTT_CA_FILE: str = ""
    MQTT_USERNAME: str = ""
    MQTT_PASSWORD: str = ""
    MQTT_TOPIC_PREFIX: str = "projolink"

    # --- Timers ---------------------------------------------------------------
    HEARTBEAT_SEC: int = 10
    INTERNET_TEST_PERIOD_SEC: int = 60          # overwritten by the backend's retained {p}/config
    PROJECTOR_TEST_PERIOD_SEC: int = 30
    FAULT_CONFIRM_COUNT: int = 2                # consecutive failed checks before a LED turns red

    # --- Network probes -------------------------------------------------------
    NET_IFACE: str = "wlan0"                    # interface that carries the classroom network
    UPLINK_IFACE: str = "eth0"                  # campus uplink
    INTERNET_DNS_NAME: str = "www.univ-constantine2.dz"
    # TCP targets used as an ICMP-free "ping" (no root needed). host:port, comma separated.
    INTERNET_TCP_TARGETS: list[str] = field(default_factory=lambda: ["1.1.1.1:53", "8.8.8.8:53", "9.9.9.9:53"])
    PROBE_TIMEOUT_SEC: float = 2.0
    WIFI_RETRY_SPIKE: int = 200                 # Wi-Fi retries per heartbeat that count as interference

    # --- Projector --------------------------------------------------------------
    PROJECTOR_HOST: str = "192.168.50.10"
    PROJECTOR_PJLINK_PORT: int = 4352
    PROJECTOR_PJLINK_PASSWORD: str = ""
    # "pjlink" = full PJLink query, "tcp" = reachability only (projector without PJLink)
    PROJECTOR_CHECK: str = "pjlink"

    # --- Presentation session -------------------------------------------------
    CAST_SERVICE: str = "projolink-cast"        # systemd unit of the screen-receiver software
    CAST_PORTS: list[int] = field(default_factory=lambda: [7236, 7250])  # Miracast/RTSP ports

    # --- Hardware -----------------------------------------------------------------
    # auto = real GPIO on a Raspberry Pi, console mock elsewhere; gpio; mock
    LED_BACKEND: str = "auto"

    # --- Watchdog -----------------------------------------------------------------
    # Reboot the box if the broker stays unreachable this long (0 = never).
    # A reboot is never done while a presentation is running.
    WATCHDOG_REBOOT_AFTER_MIN: int = 30

    @property
    def room(self) -> str:
        return self.ROOM_ID.strip().lower()

    @property
    def state_dir(self) -> Path:
        path = Path(self.STATE_DIR)
        path.mkdir(parents=True, exist_ok=True)
        return path


def load_settings(env_file: str | os.PathLike | None = None, **overrides) -> Settings:
    raw = _load_dotenv(Path(env_file) if env_file else BASE_DIR / ".env")
    raw.update({k: v for k, v in os.environ.items() if k in Settings.__dataclass_fields__})
    s = Settings()
    for f in fields(Settings):
        if f.name not in raw:
            continue
        value = raw[f.name]
        current = getattr(s, f.name)
        if isinstance(current, bool):
            setattr(s, f.name, _to_bool(value))
        elif isinstance(current, int):
            setattr(s, f.name, int(value))
        elif isinstance(current, float):
            setattr(s, f.name, float(value))
        elif isinstance(current, list):
            items = json.loads(value) if value.startswith("[") else [v.strip() for v in value.split(",") if v.strip()]
            setattr(s, f.name, [type(current[0])(i) for i in items] if current else items)
        else:
            setattr(s, f.name, value)
    for key, value in overrides.items():
        if value is not None:
            setattr(s, key, value)
    return s
