"""Plain-language diagnosis from the four LEDs (text ported from the frontend mock data)."""

FAULT_TYPE_BY_COMPONENT = {
    "gateway": "gateway_offline",
    "internet": "internet_drop",
    "projector": "projector_not_answering",
    "wifi": "wifi_interference",
}

ALERT_TEMPLATES = {
    "projector": {
        "title": "Projector not answering",
        "severity": "critical",
        "detail": "Gateway {room} is online, but the projector stopped replying on PJLink (port 4352).",
        "fix": "Run a projector re-test; if unreachable, inspect ceiling AC power or the Ethernet patch in {room}.",
    },
    "internet": {
        "title": "Campus Internet lost",
        "severity": "warning",
        "detail": "Gateway {room} cannot reach the campus uplink while the local projector link is still up.",
        "fix": "Re-run the Internet test; if DNS still fails, check the floor switch port and VLAN uplink.",
    },
    "gateway": {
        "title": "Gateway offline",
        "severity": "critical",
        "detail": "No heartbeat from gateway {room} within the configured timeout.",
        "fix": "Check PoE/power on the gateway; cycle the switch port if it does not come back.",
    },
    "wifi": {
        "title": "Wi-Fi channel interference",
        "severity": "warning",
        "detail": "Gateway {room} reports a packet-retry spike on its Wi-Fi channel.",
        "fix": "Move the gateway AP to a clean 5 GHz channel and keep RSSI above -60 dBm.",
    },
}


def diagnose(leds: dict[str, str], room_id: str, internet_error: str | None = None) -> tuple[str, str]:
    gw, inet, proj, sess = leds["gateway"], leds["internet"], leds["projector"], leds["session"]
    if gw == "fault":
        return (
            "The gateway stopped sending heartbeats; the room's live state is unknown.",
            "Check power/PoE on the gateway and the switch port. Commands cannot reach it until it is back.",
        )
    if proj == "fault" and inet == "fault":
        return (
            "The gateway is up, but both the projector and campus Internet are failing.",
            "Check the room switch or patch panel first: it is the common link for both.",
        )
    if proj == "fault":
        return (
            "The gateway is fine; the projector stopped answering.",
            "Re-test the projector link or check if the ceiling breaker/cable at the mount was switched off.",
        )
    if inet == "fault":
        reason = f" ({internet_error})" if internet_error else ""
        return (
            f"The gateway and projector are reachable locally, but the campus uplink failed{reason}.",
            f"Re-run the Internet test; if it still fails, inspect the floor switch port for {room_id}.",
        )
    if sess == "active":
        return ("Presentation in progress. Gateway, campus Internet, and projector are steady.", "No action needed.")
    return ("All four checks are quiet and healthy. Ready for the next class.", "No action needed.")
