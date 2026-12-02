"""
Managers layer: the gateway's logic, between the services and the drivers.

    LightManager    component state → LED colours (uses LedDriver)
    HealthManager   reads the sensor drivers, debounces faults, builds MQTT payloads
    CommandManager  remote commands + install-wizard checks, with the "never cut a
                    presentation" guard
    EventLog        local memory of events on the SD card
"""

from gateway.managers.command_manager import CommandManager, CommandResult
from gateway.managers.event_log import EventLog
from gateway.managers.health_manager import HealthManager
from gateway.managers.light_manager import LightManager

__all__ = ["CommandManager", "CommandResult", "EventLog", "HealthManager", "LightManager"]
