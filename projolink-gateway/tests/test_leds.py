import asyncio

from gateway.drivers.led_driver import MAX_LIT, PIN_MAP, LedDriver
from gateway.managers.light_manager import LightManager


def test_pin_map_matches_tp3b_wiring():
    assert PIN_MAP == {
        ("gateway", "green"): 17, ("gateway", "red"): 27,
        ("internet", "green"): 22, ("internet", "red"): 5,
        ("projector", "green"): 6, ("projector", "red"): 13,
        ("session", "green"): 19, ("session", "red"): 26,
    }


def test_state_to_colour():
    leds = LedDriver("mock")
    lights = LightManager(leds)
    lights.show_all({"gateway": "ok", "internet": "fault", "projector": "ok", "session": "idle"})
    snap = leds.snapshot()
    assert snap["gateway.green"] == "on" and snap["gateway.red"] == "off"
    assert snap["internet.green"] == "off" and snap["internet.red"] == "blink"
    assert snap["session.green"] == "off" and snap["session.red"] == "off"

    lights.show("internet", "ok")  # recovery
    assert leds.snapshot()["internet.red"] == "off" and leds.snapshot()["internet.green"] == "on"

    lights.show("session", "active")
    assert leds.snapshot()["session.green"] == "on"


def test_never_more_than_four_leds_lit():
    leds = LedDriver("mock")
    lights = LightManager(leds)
    for state in ("ok", "fault", "waiting", "active", "idle"):
        lights.show_all({f: state for f in ("gateway", "internet", "projector", "session")})
        assert leds.lit_count() <= MAX_LIT


def test_wifi_has_no_led():
    lights = LightManager(LedDriver("mock"))
    lights.show("wifi", "interference")
    assert "wifi" not in lights.shown()


def test_self_test_leaves_everything_off():
    leds = LedDriver("mock")
    asyncio.run(LightManager(leds).self_test(step=0))
    assert leds.lit_count() == 0
