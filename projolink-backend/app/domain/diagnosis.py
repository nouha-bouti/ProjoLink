"""
Plain-language diagnosis from the four LEDs.

Chain of Responsibility: an ordered list of rules; the first rule that matches the LEDs gives
the headline and the next step. A new situation = one new rule, inserted at the right priority.
"""

from collections.abc import Callable
from dataclasses import dataclass

Leds = dict[str, str]


@dataclass(frozen=True)
class DiagnosisRule:
    matches: Callable[[Leds], bool]
    headline: str
    next_step: str

    def explain(self, room_id: str, internet_error: str | None) -> tuple[str, str]:
        reason = f" ({internet_error})" if internet_error else ""
        return (self.headline.format(room=room_id, reason=reason),
                self.next_step.format(room=room_id, reason=reason))


RULES: list[DiagnosisRule] = [
    DiagnosisRule(
        lambda l: l["gateway"] == "fault",
        "The gateway stopped sending heartbeats; the room's live state is unknown.",
        "Check power/PoE on the gateway and the switch port. Commands cannot reach it until it is back.",
    ),
    DiagnosisRule(
        lambda l: l["projector"] == "fault" and l["internet"] == "fault",
        "The gateway is up, but both the projector and campus Internet are failing.",
        "Check the room switch or patch panel first: it is the common link for both.",
    ),
    DiagnosisRule(
        lambda l: l["projector"] == "fault",
        "The gateway is fine; the projector stopped answering.",
        "Re-test the projector link or check if the ceiling breaker/cable at the mount was switched off.",
    ),
    DiagnosisRule(
        lambda l: l["internet"] == "fault",
        "The gateway and projector are reachable locally, but the campus uplink failed{reason}.",
        "Re-run the Internet test; if it still fails, inspect the floor switch port for {room}.",
    ),
    DiagnosisRule(
        lambda l: l["session"] == "active",
        "Presentation in progress. Gateway, campus Internet, and projector are steady.",
        "No action needed.",
    ),
    DiagnosisRule(
        lambda l: True,  # default: always matches, so keep it last
        "All four checks are quiet and healthy. Ready for the next class.",
        "No action needed.",
    ),
]


def diagnose(leds: Leds, room_id: str, internet_error: str | None = None) -> tuple[str, str]:
    rule = next(r for r in RULES if r.matches(leds))
    return rule.explain(room_id, internet_error)
