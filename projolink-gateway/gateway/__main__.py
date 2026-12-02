"""
ProjoLink classroom gateway.

    python -m gateway                    run (reads .env)
    python -m gateway --mock             run on a laptop: LEDs printed in the log, no reboot
    python -m gateway --room S12         force the room (otherwise var/room_id or provisioning mode)
    python -m gateway --check            read every sensor once, print JSON, exit
    python -m gateway --led-test         light every LED, then show each state (check the wiring)
    python -m gateway --events           last 30 events of the local log
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import sys

from gateway.config import load_settings


async def _check(app) -> None:
    h = app.health
    await h.check_wifi()
    session = await h.check_session()
    internet, projector = await asyncio.gather(h.check_internet(), h.check_projector())
    print(json.dumps({
        "room": app.mqtt.room or None,
        "mac": app.mqtt.mac,
        "leds_backend": app.leds.backend,
        "heartbeat": h.heartbeat_payload(),
        "status": h.status_payload(),
        "net": h.last.get("net"),
        "projector": projector.payload() | {"detail": projector.detail},
        "session": session.payload() | {"cast_service_running": h.cast_running},
        "internet_detail": internet.detail,
        "leds": app.lights.shown(),
    }, indent=2))


async def _led_test(app) -> None:
    print("Sweep: every LED for 0.4 s (green row, then red row)")
    await app.lights.self_test(step=0.4)
    for state in ("ok", "fault", "idle", "active", "waiting"):
        for fn in ("gateway", "internet", "projector", "session"):
            app.lights.show(fn, state if not (state == "active" and fn != "session") else "ok")
        print(f"  all functions -> {state:<7} {app.leds.snapshot()}")
        await asyncio.sleep(2)
    app.lights.shutdown()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--env", help="path to the .env file (default: projolink-gateway/.env)")
    parser.add_argument("--mock", action="store_true", help="no GPIO, no reboot: for a laptop")
    parser.add_argument("--room", help="room id, e.g. S12")
    parser.add_argument("--check", action="store_true", help="read every sensor once and exit")
    parser.add_argument("--led-test", action="store_true", help="test the 8 LEDs and exit")
    parser.add_argument("--events", action="store_true", help="print the local event log and exit")
    parser.add_argument("-v", "--verbose", action="store_true")
    args = parser.parse_args()

    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO,
                        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s", datefmt="%H:%M:%S")
    settings = load_settings(args.env, ROOM_ID=args.room)

    from gateway.app import GatewayApp  # after logging is configured

    if args.events:
        from gateway.managers.event_log import EventLog
        for e in EventLog(settings.state_dir / "events.jsonl").recent(30):
            extra = {k: v for k, v in e.items() if k not in ("at", "kind", "title") and v}
            print(f"{e['at']}  {e['kind']:<9} {e['title']}  {extra or ''}")
        return

    if not (args.check or args.led_test):
        try:
            import aiomqtt  # noqa: F401
        except ImportError:
            sys.exit("aiomqtt is missing: run `pip install -r requirements.txt` in projolink-gateway/")

    app = GatewayApp(settings, mock=args.mock)
    if sys.platform == "win32":  # aiomqtt needs the selector event loop on Windows
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    try:
        if args.check:
            asyncio.run(_check(app))
        elif args.led_test:
            asyncio.run(_led_test(app))
        else:
            asyncio.run(app.run())
    except KeyboardInterrupt:
        pass
    finally:
        app.leds.close()


if __name__ == "__main__":
    main()
