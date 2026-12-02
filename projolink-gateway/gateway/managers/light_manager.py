"""
Light manager: turns the state of each function into LED colours (TP3b semantics).

    State        Green LED     Red LED
    ok / active  on            off
    idle / off   off           off
    fault        off           blinking (0.5 s / 0.5 s)
    waiting      slow blink    off        (gateway not yet claimed by the install wizard)

One colour per function at a time, so at most 4 LEDs are lit: this keeps the HAT inside the
~26 mA GPIO budget computed in TP3b.
"""

from __future__ import annotations

import asyncio
import logging

from gateway.drivers.led_driver import FUNCTIONS, LedDriver

log = logging.getLogger("projolink.manager.light")

FAULT_BLINK = (0.5, 0.5)
WAITING_BLINK = (1.0, 1.0)
GREEN_STATES = {"ok", "active"}
DARK_STATES = {"idle", "off", "unknown"}


class LightManager:
    def __init__(self, driver: LedDriver):
        self.driver = driver
        self._shown: dict[str, str] = {}

    def show(self, function: str, state: str) -> None:
        if function not in FUNCTIONS:
            return  # e.g. "wifi" has no LED on the HAT
        if self._shown.get(function) == state:
            return
        self._shown[function] = state
        d = self.driver
        if state in GREEN_STATES:
            d.off(function, "red")
            d.on(function, "green")
        elif state == "fault":
            d.off(function, "green")
            d.blink(function, "red", *FAULT_BLINK)
        elif state == "waiting":
            d.off(function, "red")
            d.blink(function, "green", *WAITING_BLINK)
        elif state in DARK_STATES:
            d.off(function, "green")
            d.off(function, "red")
        else:
            log.warning("Unknown LED state %r for %s", state, function)
            return
        log.info("LED %-9s -> %s", function, state)

    def show_all(self, states: dict[str, str]) -> None:
        for function, state in states.items():
            self.show(function, state)

    def shown(self) -> dict[str, str]:
        return dict(self._shown)

    async def self_test(self, step: float = 0.15) -> None:
        """Boot sweep: every LED once, green then red, so a technician sees a dead LED at a glance."""
        self.driver.all_off()
        for color in ("green", "red"):
            for function in FUNCTIONS:
                self.driver.on(function, color)
                await asyncio.sleep(step)
                self.driver.off(function, color)
        self._shown.clear()

    def shutdown(self) -> None:
        self.driver.all_off()
        self._shown.clear()
