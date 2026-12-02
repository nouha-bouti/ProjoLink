import asyncio

from gateway.managers.command_manager import CommandManager


def test_fault_needs_two_failed_checks(health, fakes):
    async def go():
        await health.check_internet()
        assert health.state("internet") == "ok"
        fakes["network"].internet_ok = False
        await health.check_internet()
        assert health.state("internet") == "ok"          # one failure: not confirmed yet
        await health.check_internet()
        assert health.state("internet") == "fault"       # second failure: LED turns red
        fakes["network"].internet_ok = True
        await health.check_internet()
        assert health.state("internet") == "ok"          # recovery is immediate

    asyncio.run(go())


def test_status_payload_matches_backend_contract(health, fakes):
    async def go():
        fakes["projector"].ok = False
        for _ in range(2):
            await health.check_projector()
        await health.check_internet()
        fakes["session"].active = True
        await health.check_session()
        return health.status_payload()

    status = asyncio.run(go())
    assert status["gw"] == "ok" and status["inet"] == "ok" and status["proj"] == "fault"
    assert status["sess"] == "active" and "since" in status


def test_receiver_down_shows_red_session_but_reports_idle(health, fakes):
    fakes["system"].cast = False
    asyncio.run(health.check_session())
    assert health.state("session") == "fault"
    assert health.status_payload()["sess"] == "idle" and health.status_payload()["cast"] == "down"


def test_wifi_interference_on_retry_spike(health, fakes):
    async def go():
        await health.check_wifi()                        # baseline counter
        fakes["wifi"].retries += 1000
        await health.check_wifi()                        # 1st spike: not confirmed yet
        assert health.state("wifi") == "ok"
        fakes["wifi"].retries += 1000
        await health.check_wifi()                        # 2nd spike: interference
        return health.state("wifi")

    assert asyncio.run(go()) == "interference"


def test_listeners_receive_state_changes(health, fakes):
    seen = []
    health.subscribe(lambda event, data: seen.append((event, data.get("component"), data.get("new"))))
    asyncio.run(health.check_projector())
    assert ("state", "projector", "ok") in seen
    assert any(e == "reading" for e, *_ in seen)


def _commands(settings, health, fakes):
    return CommandManager(settings, health, fakes["system"], fakes["network"], fakes["projector"])


def test_reboot_refused_during_presentation(settings, health, fakes):
    async def go():
        fakes["session"].active = True
        await health.check_session()
        cm = _commands(settings, health, fakes)
        refused = await cm.execute({"id": 1, "action": "reboot_gateway"})
        allowed = await cm.execute({"id": 2, "action": "reboot_gateway", "override": True})
        return refused, allowed

    refused, allowed = asyncio.run(go())
    assert not refused.ok and "presentation" in refused.detail
    assert allowed.ok and allowed.followup is not None


def test_retest_and_unknown_action(settings, health, fakes):
    async def go():
        cm = _commands(settings, health, fakes)
        fakes["projector"].ok = False
        bad = await cm.execute({"id": 3, "action": "retest_projector"})
        fakes["projector"].ok = True
        good = await cm.execute({"id": 4, "action": "retest_projector"})
        unknown = await cm.execute({"id": 5, "action": "format_disk"})
        restart = await cm.execute({"id": 6, "action": "restart_service"})
        return bad, good, unknown, restart

    bad, good, unknown, restart = asyncio.run(go())
    assert not bad.ok and good.ok and good.detail.startswith("PJLink reply OK")
    assert not unknown.ok
    assert restart.ok and fakes["system"].restarts == 1


def test_install_wizard_checks(settings, health, fakes):
    results = asyncio.run(_commands(settings, health, fakes).run_checks(["uplink", "port8883", "projnet", "pjlink"]))
    assert results["uplink"]["status"] == "pass"
    assert results["port8883"]["status"] == "fail"
    assert results["projnet"]["status"] == "pass"
    assert results["pjlink"]["status"] == "pass"
