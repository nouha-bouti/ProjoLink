"""The four status LEDs of a classroom (+ Wi-Fi) and what counts as a fault."""

LED_FIELDS = {
    "gateway": "gateway_led",
    "internet": "internet_led",
    "projector": "projector_led",
    "session": "session_led",
    "wifi": "wifi_status",
}
FAULT_VALUES = {"fault", "interference"}
HEALTHY_LEDS = {"gateway": "ok", "internet": "ok", "projector": "ok", "session": "idle"}
FAULT_COMPONENTS = ("gateway", "internet", "projector")  # the ones that make a room "need attention"
