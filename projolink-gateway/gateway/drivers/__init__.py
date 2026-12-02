"""
Drivers layer: the only code that touches hardware, the kernel or the network directly.

    LedDriver        8 status LEDs on GPIO (actuator, TP3b HAT)
    NetworkDriver    campus uplink / Internet probes (sensor)
    WifiDriver       classroom Wi-Fi signal, channel, retries (sensor)
    ProjectorDriver  PJLink on TCP 4352: state + power control (sensor + actuator)
    SessionDriver    teacher laptops connected to the screen receiver (sensor)
    SystemDriver     SoC temperature, uptime, service restart, reboot (sensor + actuator)
"""

from gateway.drivers.led_driver import LedDriver
from gateway.drivers.network_driver import NetworkDriver
from gateway.drivers.projector_driver import ProjectorDriver
from gateway.drivers.session_driver import SessionDriver
from gateway.drivers.system_driver import SystemDriver
from gateway.drivers.wifi_driver import WifiDriver

__all__ = ["LedDriver", "NetworkDriver", "ProjectorDriver", "SessionDriver", "SystemDriver", "WifiDriver"]
