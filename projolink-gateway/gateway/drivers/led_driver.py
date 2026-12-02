"""
Diode driver: the 8 status LEDs of the ProjoLink HAT (TP3b).

Each LED is wired GPIO → 220 Ω → LED → GND, so a HIGH pin lights it (active high).

    Function     Green LED (normal)     Red LED (fault, blinking)
    Gateway      LED1  GPIO17 (pin 11)  LED2  GPIO27 (pin 13)
    Internet     LED3  GPIO22 (pin 15)  LED4  GPIO5  (pin 29)
    Projector    LED5  GPIO6  (pin 31)  LED6  GPIO13 (pin 33)
    Session      LED7  GPIO19 (pin 35)  LED8  GPIO26 (pin 37)

This layer only knows "LED x on / off / blink". What the colours mean is decided
one layer up, in `managers/light_manager.py`.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

log = logging.getLogger("projolink.driver.led")

FUNCTIONS = ("gateway", "internet", "projector", "session")
COLORS = ("green", "red")

# (function, colour) -> BCM GPIO number, exactly as in the TP3b wiring table.
PIN_MAP: dict[tuple[str, str], int] = {
    ("gateway", "green"): 17,
    ("gateway", "red"): 27,
    ("internet", "green"): 22,
    ("internet", "red"): 5,
    ("projector", "green"): 6,
    ("projector", "red"): 13,
    ("session", "green"): 19,
    ("session", "red"): 26,
}

# Sanity limits from the TP3b sizing: ~6-7 mA per LED, at most 4 lit at once.
MAX_LIT = 4


@dataclass
class LedState:
    mode: str = "off"            # off | on | blink
    on_time: float = 0.0
    off_time: float = 0.0


class _MockLed:
    """Stands in for gpiozero.LED on a laptop or in tests."""

    def __init__(self, pin: int):
        self.pin = pin

    def on(self) -> None: ...
    def off(self) -> None: ...
    def blink(self, on_time: float, off_time: float, background: bool = True) -> None: ...
    def close(self) -> None: ...


def _gpio_available() -> bool:
    try:
        import gpiozero  # noqa: F401
    except ImportError:
        return False
    try:
        with open("/proc/device-tree/model", encoding="utf-8") as fh:
            return "raspberry pi" in fh.read().lower()
    except OSError:
        return False


def _gpio_led(pin: int):
    from gpiozero import LED  # imported here so the mock works without gpiozero

    return LED(pin, active_high=True, initial_value=False)


# Factory: one way to build an LED per backend. A new board (e.g. an I2C LED expander) =
# one more entry here; LedDriver and the managers above it do not change.
LED_FACTORIES = {"gpio": _gpio_led, "mock": _MockLed}


class LedDriver:
    """Drives the 8 LEDs. `backend`: "auto", "gpio" or "mock"."""

    def __init__(self, backend: str = "auto"):
        use_gpio = backend == "gpio" or (backend == "auto" and _gpio_available())
        self.backend = "gpio" if use_gpio else "mock"
        self._state: dict[tuple[str, str], LedState] = {key: LedState() for key in PIN_MAP}
        make_led = LED_FACTORIES[self.backend]
        self._leds: dict[tuple[str, str], object] = {key: make_led(pin) for key, pin in PIN_MAP.items()}
        log.info("LED driver ready (%s backend, %d LEDs)", self.backend, len(PIN_MAP))

    # ---- primitive operations ------------------------------------------------
    def on(self, function: str, color: str) -> None:
        key = self._key(function, color)
        self._leds[key].on()
        self._set(key, LedState("on"))

    def off(self, function: str, color: str) -> None:
        key = self._key(function, color)
        self._leds[key].off()
        self._set(key, LedState("off"))

    def blink(self, function: str, color: str, on_time: float = 0.5, off_time: float = 0.5) -> None:
        key = self._key(function, color)
        if self._state[key] == LedState("blink", on_time, off_time):
            return  # restarting gpiozero's blink thread would make the LED stutter
        self._leds[key].blink(on_time=on_time, off_time=off_time, background=True)
        self._set(key, LedState("blink", on_time, off_time))

    def all_off(self) -> None:
        for function, color in PIN_MAP:
            self.off(function, color)

    def state(self, function: str, color: str) -> LedState:
        return self._state[self._key(function, color)]

    def snapshot(self) -> dict[str, str]:
        """{"gateway.green": "on", ...} — used by tests and the --led-test CLI."""
        return {f"{f}.{c}": s.mode for (f, c), s in self._state.items()}

    def lit_count(self) -> int:
        return sum(1 for s in self._state.values() if s.mode != "off")

    def close(self) -> None:
        self.all_off()
        for led in self._leds.values():
            led.close()

    # ---- helpers -------------------------------------------------------------
    @staticmethod
    def _key(function: str, color: str) -> tuple[str, str]:
        key = (function, color)
        if key not in PIN_MAP:
            raise ValueError(f"Unknown LED {function}/{color}")
        return key

    def _set(self, key: tuple[str, str], state: LedState) -> None:
        if self._state[key] != state:
            self._state[key] = state
            log.debug("LED %s.%s (GPIO%d) -> %s", key[0], key[1], PIN_MAP[key], state.mode)
        if self.lit_count() > MAX_LIT:
            log.warning("%d LEDs lit at once: above the 4-LED current budget of the HAT", self.lit_count())
