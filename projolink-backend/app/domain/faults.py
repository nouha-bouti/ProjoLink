"""
Factory pattern: the one place that knows how to build an incident or an alert.

The state engine says "projector of B04 is down"; the factory turns that into the right
Incident (with its first timeline lines) and the right Alert (title, severity, suggested fix).
Adding a fault type = one entry in the tables below, no change in the engine.
"""

from datetime import datetime

from app.models import Alert, Incident, IncidentTimeline, Room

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


FAULT_EVENT_TITLES = {
    "gateway": "Gateway heartbeat lost",
    "internet": "Campus Internet check failed",
    "projector": "Projector not answering (PJLink check failed)",
    "wifi": "Wi-Fi channel interference detected",
}
RECOVERY_EVENT_TITLES = {
    "gateway": "Gateway heartbeat restored",
    "internet": "Campus Internet check passed",
    "projector": "Projector answered PJLink again",
    "wifi": "Wi-Fi channel stable again",
}


class FaultFactory:
    @staticmethod
    def incident(room_id: str, component: str, started_at: datetime, detected_at: datetime) -> Incident:
        tpl = ALERT_TEMPLATES[component]
        incident = Incident(room_id=room_id, fault_type=FAULT_TYPE_BY_COMPONENT[component], started_at=started_at,
                            detected_at=detected_at, resolution="open", timeline=[])
        detect_sec = int((detected_at - started_at).total_seconds())
        incident.timeline.append(IncidentTimeline(at=started_at, label=f"{tpl['title']} reported by gateway", kind="info"))
        incident.timeline.append(IncidentTimeline(
            at=detected_at, label=f"Fault confirmed after {detect_sec} s · {component} LED turned red", kind="fault"))
        return incident

    @staticmethod
    def system_alert(room: Room, component: str, incident_id: int, now: datetime) -> Alert:
        tpl = ALERT_TEMPLATES[component]
        return Alert(
            room_id=room.id,
            incident_id=incident_id,
            source="system",
            title=tpl["title"],
            detail=tpl["detail"].format(room=room.id),
            severity=tpl["severity"],
            status="active",
            opened_at=now,
            notes="",
            leds_snapshot=room.state.leds(),
            suggested_fix=tpl["fix"].format(room=room.id),
        )

    @staticmethod
    def teacher_report_alert(room_id: str, message: str | None, leds: dict, now: datetime) -> Alert:
        return Alert(
            room_id=room_id, source="teacher", title="Teacher reported a problem via QR page",
            detail=f'Instructor in room {room_id} tapped "Report a problem".' + (f" Message: {message[:500]}" if message else ""),
            severity="critical", status="active", opened_at=now, notes="", leds_snapshot=leds,
            suggested_fix="Contact the room or run an immediate PJLink and network probe.",
        )
