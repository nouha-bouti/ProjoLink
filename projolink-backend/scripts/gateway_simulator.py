"""
Fake classroom gateways: publishes heartbeats/status for the 40 seed rooms and answers commands.

    python -m scripts.gateway_simulator                 # S12 projector + B04 Internet faults, like the mock
    python -m scripts.gateway_simulator --healthy       # start with every room healthy
    python -m scripts.gateway_simulator --chaos         # random faults and recoveries over time
    python -m scripts.gateway_simulator --heal-on-retest   # "Re-test" commands fix the fault
    python -m scripts.gateway_simulator --reset         # forget saved fixes, back to the mock faults

Like real gateways, the simulator remembers each room's state between restarts
(scripts/.simulator_state.json): a room you fixed stays fixed.

Talks to the same broker as the API (MQTT_HOST / MQTT_PORT from .env).
"""

import argparse
import asyncio
import json
import random
import sys
from datetime import datetime, timezone
from pathlib import Path

import aiomqtt

from app.core.config import settings
from scripts.seed import ROOMS

P = settings.MQTT_TOPIC_PREFIX
UNCLAIMED_MAC = "a4:cf:12:9b:08:4e"
# Compatibility check answers: (pass detail, fail detail)
CHECK_DETAILS = {
    "uplink": ("DHCP lease 10.42.99.20 · DNS OK · 16 ms", "No DHCP lease on the wall jack"),
    "port8883": ("TLS handshake with the MQTT broker OK on port 8883", "TCP 8883 blocked by firewall"),
    "projnet": ("Projector 192.168.50.20 reachable from the gateway", "Projector not found on the gateway subnet"),
    "pjlink": ("PJLink class 1 · power standby · input HDMI1", "No answer on PJLink port 4352"),
}


STATE_FILE = Path(__file__).with_name(".simulator_state.json")


def load_state() -> dict:
    try:
        return json.loads(STATE_FILE.read_text())
    except (OSError, ValueError):
        return {}


def save_state(rooms: dict) -> None:
    """Remember Internet/projector state so a fixed room stays fixed after a restart."""
    try:
        STATE_FILE.write_text(json.dumps({rid: {"inet": r.inet, "proj": r.proj} for rid, r in rooms.items()}, indent=1))
    except OSError as e:
        print(f"[state] could not save {STATE_FILE.name}: {e}")


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class Room:
    def __init__(self, rid: str, live: bool, fault: str | None, idx: int):
        self.id, self.idx = rid, idx
        self.topic = f"{P}/{rid.lower()}"
        self.sess = "active" if live else "idle"
        self.inet = "fault" if fault == "internet" else "ok"
        self.proj = "fault" if fault == "projector" else "ok"
        self.offline_until = 0.0
        self.fault_since = now_iso() if fault else None
        self.img_s: int | None = None  # seconds until the first image of the current session


def time_to_first_image(r: "Room") -> int | None:
    """Fake measurement: seconds between the teacher connecting and the first usable image."""
    if r.proj == "fault":
        return None  # projector not answering: no image at all
    if random.random() < 0.06:
        return random.randint(240, 600)  # slow start (wrong input, cable reseated...)
    return random.randint(45, 180)


async def publish_room(client: aiomqtt.Client, r: Room, full: bool) -> None:
    await client.publish(f"{r.topic}/heartbeat", json.dumps({
        "ver": "2.3.8" if r.idx % 5 == 0 else "2.4.1", "uptime_h": 300 + r.idx, "rssi": -48 - r.idx % 18 + random.randint(-2, 2),
        "ch": [1, 6, 11, 36, 44][r.idx % 5], "temp_c": round(42 + random.random() * 4, 1),
        "latency_ms": 11 + r.idx % 19 + random.randint(0, 4),
    }), qos=0)
    status = {"gw": "ok", "inet": r.inet, "proj": r.proj, "sess": r.sess}
    if r.sess == "active" and r.img_s is not None:
        status["img_s"] = r.img_s
    if r.fault_since:
        status["since"] = r.fault_since
    await client.publish(f"{r.topic}/status", json.dumps(status), qos=1, retain=True)
    if full:
        await client.publish(f"{r.topic}/net", json.dumps(
            {"dns": "ok", "latency_ms": random.choice([18, 22]), "loss": 0, "ssid": f"Campus-Proj-{r.id}"}
            if r.inet == "ok" else {"dns": "timeout", "loss": 100, "ssid": f"Campus-Proj-{r.id}"}), qos=1)
        await client.publish(f"{r.topic}/projector", json.dumps(
            {"pjlink": "ok", "power": "on" if r.sess == "active" else "standby", "lamp_h": 1200 + r.idx * 7, "input": "HDMI1"}
            if r.proj == "ok" else {"pjlink": "timeout"}), qos=1)


async def run(args) -> None:
    rooms = {rid: Room(rid, live and not args.healthy, None if args.healthy else fault, i)
             for i, (rid, _b, _f, live, fault, _pos) in enumerate(ROOMS)}
    if args.reset or args.healthy:
        STATE_FILE.unlink(missing_ok=True)
    else:
        saved = load_state()
        for rid, st in saved.items():
            r = rooms.get(rid)
            if r is None:
                continue  # rooms added by the install wizard come back through their retained "assign"
            r.inet = "fault" if st.get("inet") == "fault" else "ok"
            r.proj = "fault" if st.get("proj") == "fault" else "ok"
            r.fault_since = now_iso() if "fault" in (r.inet, r.proj) else None
        if saved:
            broken = [rid for rid, r in rooms.items() if "fault" in (r.inet, r.proj)]
            print(f"[state] restored from {STATE_FILE.name} · faults: {', '.join(broken) or 'none'} "
                  f"(use --reset to go back to the mock faults)")
    loop = asyncio.get_running_loop()
    # The "new box" waiting on the provisioning VLAN. Once the install wizard claims it,
    # it becomes a classroom gateway and a fresh unclaimed box takes its place.
    unclaimed = {"mac": UNCLAIMED_MAC}

    async with aiomqtt.Client(hostname=settings.MQTT_HOST, port=settings.MQTT_PORT,
                              username=settings.MQTT_USERNAME, password=settings.MQTT_PASSWORD,
                              identifier="projolink-simulator") as client:
        await client.subscribe(f"{P}/+/cmd", qos=1)
        await client.subscribe(f"{P}/provision/+/check", qos=1)
        await client.subscribe(f"{P}/provision/+/assign", qos=1)
        print(f"Simulating {len(rooms)} gateways on {settings.MQTT_HOST}:{settings.MQTT_PORT}. Ctrl+C to stop.")

        async def ticker():
            tick = 0
            while True:
                t = loop.time()
                for r in list(rooms.values()):
                    if r.offline_until > t:
                        continue
                    if random.random() < 0.01:  # sessions come and go
                        r.sess = "idle" if r.sess == "active" else "active"
                        r.img_s = time_to_first_image(r) if r.sess == "active" else None
                    if args.chaos and random.random() < 0.003:
                        comp = random.choice(["inet", "proj"])
                        setattr(r, comp, "fault" if getattr(r, comp) == "ok" else "ok")
                        r.fault_since = now_iso() if "fault" in (r.inet, r.proj) else None
                        save_state(rooms)
                        print(f"[chaos] {r.id} {comp} -> {getattr(r, comp)}")
                    await publish_room(client, r, full=tick % 3 == 0)
                if tick % 3 == 0:
                    await client.publish(f"{P}/provision/announce",
                                         json.dumps({"mac": unclaimed["mac"], "ver": "2.4.1", "ip": "10.42.99.20"}), qos=0)
                tick += 1
                await asyncio.sleep(args.interval)

        async def handle_cmd(room: Room, cmd: dict):
            action, cid = cmd.get("action"), cmd.get("id", 0)
            await asyncio.sleep(random.uniform(0.15, 0.4))
            ok, detail = True, None
            if action == "retest_projector":
                if room.proj == "fault" and not args.heal_on_retest:
                    ok, detail = False, "Still no reply on PJLink (port 4352)"
                else:
                    room.proj, detail = "ok", f"PJLink reply OK ({random.randint(10, 20)} ms)"
            elif action == "retest_internet":
                if room.inet == "fault" and not args.heal_on_retest:
                    ok, detail = False, "DNS lookup timed out on 10.42.0.1"
                else:
                    room.inet, detail = "ok", f"Internet check passed ({random.choice([18, 22])} ms)"
            elif action == "restart_service":
                detail = "projolink-cast restarted in 3.2 s"
            elif action == "reboot_gateway":
                detail, room.offline_until, room.sess = "Rebooting (back in ~20 s)", loop.time() + 20, "idle"
            elif action == "reconnect_mqtt":
                detail = "TLS session re-established"
            if "fault" not in (room.inet, room.proj):
                room.fault_since = None
            save_state(rooms)
            if cid:  # id 0 = fire-and-forget (diagnostics / re-test after "Mark resolved")
                await client.publish(f"{room.topic}/cmd/ack", json.dumps({"id": cid, "ok": ok, "detail": detail}), qos=1)
            if action != "reboot_gateway":
                await publish_room(client, room, full=True)
            print(f"[cmd] {room.id} {action} -> {'OK' if ok else 'FAIL'} {detail or ''}")

        async def handle_check(mac: str, payload: dict):
            await asyncio.sleep(2)
            results = {}
            forced = set(payload.get("simulate_fail") or [])
            for c in payload.get("checks", []):
                fail = (c == "port8883" and args.compat_fail) or c in forced
                results[c] = {"status": "fail" if fail else "pass",
                              "detail": CHECK_DETAILS[c][1 if fail else 0] if c in CHECK_DETAILS else ("Failed" if fail else "OK")}
            await client.publish(f"{P}/provision/{mac}/check/result",
                                 json.dumps({"run_id": payload.get("run_id"), "results": results}), qos=1)
            print(f"[check] {mac} run {payload.get('run_id')} -> {results}")

        async def listener():
            async for message in client.messages:
                parts = str(message.topic).split("/")
                try:
                    payload = json.loads(message.payload)
                except (json.JSONDecodeError, TypeError):
                    continue
                if parts[1] == "provision":
                    if parts[3] == "check":
                        asyncio.create_task(handle_check(parts[2], payload))
                    elif parts[3] == "assign":
                        rid = str(payload.get("room_id") or "").upper()
                        print(f"[provision] {parts[2]} assigned to room {rid}")
                        if rid and rid not in rooms:  # start simulating the new classroom
                            rooms[rid] = Room(rid, False, None, len(rooms))
                            await publish_room(client, rooms[rid], full=True)
                        if parts[2] == unclaimed["mac"]:
                            unclaimed["mac"] = "a4:cf:12:" + ":".join(f"{random.randint(0, 255):02x}" for _ in range(3))
                            print(f"[provision] new unclaimed box {unclaimed['mac']} on the provisioning VLAN")
                elif parts[2] == "cmd" and len(parts) == 3:
                    room = rooms.get(parts[1].upper())
                    if room:
                        asyncio.create_task(handle_cmd(room, payload))

        await asyncio.gather(ticker(), listener())


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--interval", type=float, default=10, help="seconds between heartbeats (default 10)")
    parser.add_argument("--healthy", action="store_true", help="start with no faults")
    parser.add_argument("--chaos", action="store_true", help="random faults over time")
    parser.add_argument("--heal-on-retest", action="store_true", help="re-test commands fix the fault")
    parser.add_argument("--compat-fail", action="store_true", help="compatibility checks fail on port 8883")
    parser.add_argument("--reset", action="store_true", help="forget saved room states (back to the mock faults)")
    if sys.platform == "win32":  # aiomqtt needs the selector event loop on Windows
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    try:
        asyncio.run(run(parser.parse_args()))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()