from app.domain.diagnosis import RULES, diagnose

OK = {"gateway": "ok", "internet": "ok", "projector": "ok", "session": "idle"}


def leds(**over):
    return {**OK, **over}


def test_healthy_room():
    headline, step = diagnose(OK, "A01")
    assert headline.startswith("All four checks are quiet")
    assert step == "No action needed."


def test_gateway_fault_wins_over_everything():
    headline, _ = diagnose(leds(gateway="fault", internet="fault", projector="fault"), "A01")
    assert "stopped sending heartbeats" in headline


def test_projector_and_internet_together_point_to_the_switch():
    headline, step = diagnose(leds(internet="fault", projector="fault"), "A01")
    assert "both the projector and campus Internet" in headline
    assert "switch" in step


def test_internet_fault_mentions_reason_and_room():
    headline, step = diagnose(leds(internet="fault"), "B04", "DNS timeout")
    assert headline.endswith("campus uplink failed (DNS timeout).")
    assert step.endswith("floor switch port for B04.")


def test_live_session():
    assert diagnose(leds(session="active"), "A01")[0].startswith("Presentation in progress")


def test_last_rule_is_the_default():
    assert RULES[-1].matches({}) is True
