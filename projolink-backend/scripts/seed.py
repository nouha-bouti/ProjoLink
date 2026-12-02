"""
Load the demo data of the original design (40 rooms, staff accounts, alerts, incidents) into the database.

    python -m scripts.seed           # insert (fails if data already exists)
    python -m scripts.seed --reset   # wipe all ProjoLink tables first

All times are relative to "now", so the UI looks like the mock whenever you seed.
"""

import argparse
import asyncio
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import text

from app.core.config import settings
from app.core.permissions import ROLE_PRESETS
from app.core.security import hash_password, hash_token, new_token, utcnow
from app.db.session import SessionLocal, engine
from app.models import (
    Alert, AuditLog, Building, Command, CommandTarget, Gateway, Incident, IncidentTimeline, Role, Room, RoomEvent,
    RoomState, RoomStateChange, SystemSettings, User, UserScopeBuilding, UserToken,
)
from app.domain.diagnosis import diagnose

SEED_PASSWORD = "ProjoLink-2026!"
S = settings.DB_SCHEMA

BUILDINGS = [("S", "Science Wing", 1), ("A", "Amphitheaters", 2), ("B", "Business Hall", 3), ("C", "Computer Labs", 4)]
PROJECTOR_MODELS = ["Epson EB-2250U", "Panasonic PT-VMZ50", "BenQ MH733", "Christie DHD630-GS", "Epson EB-L630U"]

# id, building, floor, live session, fault, (x, y, w, h)
ROOMS = [
    ("S01", "S", 0, True, None, (6, 12, 20, 32)), ("S02", "S", 0, False, None, (29, 12, 20, 32)),
    ("S03", "S", 0, False, None, (52, 12, 20, 32)), ("S04", "S", 0, True, None, (75, 12, 19, 32)),
    ("S05", "S", 0, False, None, (6, 58, 28, 28)), ("S06", "S", 0, False, None, (38, 58, 28, 28)),
    ("S07", "S", 1, False, None, (6, 12, 20, 32)), ("S08", "S", 1, True, None, (29, 12, 20, 32)),
    ("S09", "S", 1, False, None, (52, 12, 20, 32)), ("S10", "S", 1, False, None, (75, 12, 19, 32)),
    ("S11", "S", 1, False, None, (6, 58, 42, 28)), ("S12", "S", 1, False, "projector", (52, 58, 42, 28)),
    ("S13", "S", 2, True, None, (8, 16, 26, 30)), ("S14", "S", 2, False, None, (38, 16, 26, 30)),
    ("S15", "S", 2, False, None, (68, 16, 26, 30)), ("S16", "S", 3, False, None, (14, 22, 72, 52)),
    ("A01", "A", 0, True, None, (6, 14, 42, 34)), ("A02", "A", 0, False, None, (52, 14, 42, 34)),
    ("A03", "A", 0, False, None, (6, 56, 28, 30)), ("A04", "A", 0, False, None, (37, 56, 28, 30)),
    ("A05", "A", 1, True, None, (8, 14, 39, 34)), ("A06", "A", 1, False, None, (53, 14, 39, 34)),
    ("A07", "A", 1, False, None, (8, 56, 39, 30)), ("A08", "A", 2, False, None, (12, 18, 36, 60)),
    ("A09", "A", 2, False, None, (52, 18, 36, 60)), ("A10", "A", 3, False, None, (18, 20, 64, 56)),
    ("B01", "B", 0, False, None, (6, 14, 28, 34)), ("B02", "B", 0, False, None, (37, 14, 28, 34)),
    ("B03", "B", 1, False, None, (6, 14, 42, 34)), ("B04", "B", 1, False, "internet", (52, 14, 42, 34)),
    ("B05", "B", 1, False, None, (6, 56, 42, 30)), ("B06", "B", 2, True, None, (10, 18, 38, 58)),
    ("B07", "B", 2, False, None, (52, 18, 38, 58)), ("B08", "B", 3, False, None, (15, 20, 70, 56)),
    ("C01", "C", 0, False, None, (8, 14, 40, 34)), ("C02", "C", 0, False, None, (52, 14, 40, 34)),
    ("C03", "C", 1, False, None, (8, 56, 40, 30)), ("C04", "C", 1, False, None, (52, 56, 40, 30)),
    ("C05", "C", 2, False, None, (14, 20, 34, 56)), ("C06", "C", 2, False, None, (52, 20, 34, 56)),
]

# id, first, last, phone, role, status, all_rooms, buildings, last_login_minutes_ago
USERS = [
    (1, "Karim", "Benali", "+213 555 14 22 09", "Admin", "active", True, [], 2),
    (2, "Rania", "Zebiri", "+213 555 82 11 40", "Admin", "active", True, [], 18),
    (3, "Nadia", "Mansouri", "+213 554 09 33 17", "Technician", "active", True, [], 120),
    (4, "Yacine", "Haddad", None, "Technician", "active", False, ["B", "C"], 1440),
    (5, "Sofiane", "Larbi", None, "Technician", "active", False, ["S"], 240),
    (6, "Amira", "Bouzid", None, "Technician", "active", False, ["A"], 1440),
    (7, "Mehdi", "Kaci", None, "Technician", "invited", False, ["B"], None),
    (8, "Lina", "Charef", None, "Technician", "invited", True, [], None),
    (9, "Walid", "Bensaid", None, "Technician", "active", True, [], 300),
    (10, "Tarek", "Messaoudi", None, "Technician", "disabled", True, [], 22000),
    (11, "Samira", "Khelifi", None, "Read-only", "active", True, [], 4320),
    (12, "Nabil", "Guendouz", None, "Read-only", "active", False, ["A", "S"], 7200),
]
ROLE_IDS = {"Admin": 1, "Technician": 2, "Read-only": 3}


def ago(now: datetime, minutes: float = 0, seconds: float = 0, days: float = 0) -> datetime:
    return now - timedelta(days=days, minutes=minutes, seconds=seconds)


async def reset(db) -> None:
    tables = (await db.execute(text(f"select tablename from pg_tables where schemaname = '{S}'"))).scalars().all()
    if tables:
        await db.execute(text("truncate " + ", ".join(f'{S}."{t}"' for t in tables) + " restart identity cascade"))
    await db.execute(text(f"insert into {S}.system_settings (id) values (1) on conflict do nothing"))
    await db.commit()


async def seed() -> None:
    now = utcnow()
    async with SessionLocal() as db:
        # ---- Buildings & roles -------------------------------------------------
        db.add_all([Building(id=b, name=n, sort_order=o) for b, n, o in BUILDINGS])
        db.add_all([
            Role(id=1, name="Admin", summary="Runs the system. Everything, including accounts and settings.",
                 built_in=True, base_role="Admin", permissions=ROLE_PRESETS["Admin"]),
            Role(id=2, name="Technician", summary="Fixes rooms. Views everything, acknowledges alerts, sends commands, edits rooms.",
                 built_in=True, base_role="Technician", permissions=ROLE_PRESETS["Technician"]),
            Role(id=3, name="Read-only", summary="Watches. Views dashboards and history only, no actions.",
                 built_in=True, base_role="Read-only", permissions=ROLE_PRESETS["Read-only"]),
        ])
        await db.flush()

        # ---- Rooms, gateways, live state -----------------------------------------
        for idx, (rid, b, floor, live, fault, (x, y, w, h)) in enumerate(ROOMS):
            is_s12, is_b04 = rid == "S12", rid == "B04"
            db.add(Room(
                id=rid, name=f"Room {rid}", building_id=b, floor=floor, map_x=x, map_y=y, map_w=w, map_h=h,
                projector_model=PROJECTOR_MODELS[idx % 5],
                connection_mode="Wi-Fi client" if idx % 3 == 0 else "Ethernet",
                pjlink_supported=True, wifi_ssid=f"Campus-Proj-{rid}", public_token=new_token(),
            ))
            await db.flush()
            old_fw = idx % 5 == 0
            db.add(Gateway(
                mac=f"a4:cf:12:00:{idx // 256:02x}:{idx % 256:02x}", room_id=rid,
                firmware_version="2.3.8" if old_fw else "2.4.1",
                firmware_updated_at=ago(now, days=13 if old_fw else 4), status="claimed",
                first_seen_at=ago(now, days=60), last_seen_at=now, claimed_at=ago(now, days=60),
            ))
            leds = {"gateway": "ok", "internet": "fault" if fault == "internet" else "ok",
                    "projector": "fault" if fault == "projector" else "ok", "session": "active" if live else "idle"}
            fault_since = ago(now, minutes=6) if is_s12 else ago(now, minutes=11) if is_b04 else None
            headline, next_step = diagnose(leds, rid, "DNS timeout" if is_b04 else None)
            db.add(RoomState(
                room_id=rid, gateway_led="ok", internet_led=leds["internet"], projector_led=leds["projector"],
                session_led=leds["session"], wifi_status="ok",
                last_heartbeat_at=ago(now, seconds=9 if is_s12 else 14 if is_b04 else 4 + idx % 18),
                latency_ms=None if is_b04 else 11 + idx % 19, wifi_signal_dbm=-48 - idx % 18,
                wifi_channel=[1, 6, 11, 36, 44][idx % 5],
                internet_ok=not is_b04, internet_latency_ms=None if is_b04 else (18 if idx % 2 == 0 else 22),
                internet_error="DNS timeout" if is_b04 else None,
                projector_detail="No reply on PJLink (port 4352)" if is_s12 else "PJLink OK · Lamp warm",
                fault_since=fault_since, diagnosis_headline=headline, diagnosis_next_step=next_step,
                last_payload={}, updated_at=now,
            ))
            # Transitions (feed the 24 h timeline)
            if live:
                db.add(RoomStateChange(room_id=rid, at=ago(now, minutes=35), component="session",
                                       old_value="idle", new_value="active", source="seed"))
            if fault:
                db.add(RoomStateChange(room_id=rid, at=fault_since, component=fault,
                                       old_value="ok", new_value="fault", source="seed"))
            if idx == 3:  # S04 brief Internet dip
                db.add(RoomStateChange(room_id=rid, at=ago(now, minutes=540), component="internet",
                                       old_value="ok", new_value="fault", source="seed"))
                db.add(RoomStateChange(room_id=rid, at=ago(now, minutes=539.7), component="internet",
                                       old_value="fault", new_value="ok", source="seed"))
            # Recent events
            if is_s12:
                events = [(6, "fault", "Projector not answering (PJLink check failed)"), (13, "session", "Teacher session ended cleanly"),
                          (93, "session", "Teacher session started (Wi-Fi client)"), (166, "recovery", "Daily morning self-test passed"),
                          (1440, "command", "Gateway firmware updated to v2.4.1")]
            elif is_b04:
                events = [(11, "fault", "Campus Internet check timed out (DNS)"), (36, "session", "Session ended · 42 min duration"),
                          (78, "session", "Session started on Campus-Proj-B04"), (168, "recovery", "Morning heartbeat steady"),
                          (1440, "recovery", "Uplink brief dip (14 s) auto-recovered")]
            else:
                events = [(35 if live else 58, "session", "Live presentation started" if live else "Previous session closed cleanly"),
                          (163, "recovery", "Morning Internet & PJLink check passed"),
                          (1440, "command", "Routine MQTT keepalive verified")]
            for minutes, kind, title in events:
                db.add(RoomEvent(room_id=rid, at=ago(now, minutes=minutes), kind=kind, title=title))
        await db.flush()

        # ---- Users ----------------------------------------------------------------
        pw = hash_password(SEED_PASSWORD)
        for uid, first, last, phone, role, status, all_rooms, blds, last_login in USERS:
            db.add(User(
                id=uid, first_name=first, last_name=last, email=f"{first.lower()}.{last.lower()}@univ-constantine2.dz",
                phone=phone, role_id=ROLE_IDS[role], permissions=dict(ROLE_PRESETS[role]), status=status,
                password_hash=pw if status != "invited" else None, all_rooms=all_rooms,
                last_login_at=ago(now, minutes=last_login) if last_login else None,
                scope_buildings=[UserScopeBuilding(building_id=b) for b in blds],
            ))
            if status == "invited":  # both seed invitations are already expired
                db.add(UserToken(user_id=uid, kind="invite", token_hash=hash_token(new_token()),
                                 created_at=ago(now, days=3 if uid == 7 else 4),
                                 expires_at=ago(now, days=1 if uid == 7 else 2)))
        await db.flush()

        # ---- Incidents -------------------------------------------------------------
        def day_at(days_back: int, hh: int, mm: int) -> datetime:
            local = now.astimezone(ZoneInfo(settings.APP_TIMEZONE))
            return (local - timedelta(days=days_back)).replace(hour=hh, minute=mm, second=0, microsecond=0)

        # id, room, type, started, detect_s, duration_min (None = open), resolution, resolver id, timeline[(offset_s, label, kind)]
        incidents = [
            (47, "S12", "projector_not_answering", ago(now, minutes=6), 16, None, "open", None,
             [(0, "PJLink status poll timed out (attempt 1/3)", "info"), (16, "Fault confirmed after 16 s · LED 3 turned red", "fault"),
              (17, "Alert dispatched to Karim Benali", "info")]),
            (46, "B04", "internet_drop", ago(now, minutes=11), 21, None, "open", None,
             [(0, "Uplink probe failed DNS resolution", "info"), (21, "Internet LED switched to fault · local projection kept alive", "fault")]),
            (45, "S04", "projector_not_answering", ago(now, minutes=180), 14, 3, "manual", 1,
             [(0, "PJLink timeout during morning warm-up", "fault"), (98, "Karim issued Re-test projector command", "info"),
              (183, "Projector answered OK · incident closed", "ok")]),
            (44, "A02", "internet_drop", day_at(1, 15, 24), 18, 4, "auto", None,
             [(0, "Campus switch port renegotiated", "fault"), (242, "Uplink restored · Internet check passed (18 ms)", "ok")]),
            (43, "C03", "gateway_offline", day_at(1, 11, 9), 90, 7, "manual", 4,
             [(0, "Heartbeat missed for 90 s", "fault"), (320, "PoE port cycled on floor C1 switch", "info"),
              (424, "Gateway booted and reconnected to MQTT broker", "ok")]),
            (42, "S09", "wifi_interference", day_at(2, 14, 15), 22, 5, "manual", 3,
             [(0, "High channel utilization detected on ch 11", "fault"), (294, "Switched gateway AP to 5 GHz ch 44", "ok")]),
            (41, "B02", "projector_not_answering", day_at(3, 9, 41), 15, 9, "manual", 1,
             [(0, "Projector disconnected from room switch", "fault"), (546, "Patch cable reseated by technician", "ok")]),
            (40, "A07", "internet_drop", day_at(4, 16, 4), 19, 2, "auto", None,
             [(0, "Brief DHCP lease renewal stall", "fault"), (126, "Internet check passed (19 ms)", "ok")]),
        ]
        for iid, room, ftype, started, det, dur, resolution, resolver, tl in incidents:
            db.add(Incident(
                id=iid, room_id=room, fault_type=ftype, started_at=started, detected_at=started + timedelta(seconds=det),
                resolved_at=started + timedelta(minutes=dur) if dur else None, resolution=resolution,
                resolved_by_user_id=resolver,
                timeline=[IncidentTimeline(at=started + timedelta(seconds=o), label=lbl, kind=k) for o, lbl, k in tl],
            ))
        await db.flush()

        # ---- Alerts ------------------------------------------------------------------
        ok_leds = {"gateway": "ok", "internet": "ok", "projector": "ok", "session": "idle"}
        db.add_all([
            Alert(id=1042, room_id="S12", incident_id=47, title="Projector not answering", severity="critical", status="active",
                  detail="Gateway S12 is online and Internet is steady, but the Epson EB-2250U stopped replying on Ethernet.",
                  opened_at=ago(now, minutes=6), notes="", leds_snapshot={**ok_leds, "projector": "fault"},
                  suggested_fix="Run a projector re-test; if unreachable, inspect ceiling AC power or Ethernet patch in S12."),
            Alert(id=1037, room_id="B04", incident_id=46, title="Campus Internet lost during standby", severity="warning", status="active",
                  detail="Gateway B04 cannot resolve campus DNS while local Wi-Fi AP and projector remain reachable.",
                  opened_at=ago(now, minutes=11), notes="Teachers can still cast locally, but cloud slides will stall.",
                  leds_snapshot={**ok_leds, "internet": "fault"},
                  suggested_fix="Re-run Internet test and verify VLAN 42 uplink on Business Hall Floor 1 switch."),
            Alert(id=918, room_id="A04", title="Brief Wi-Fi channel interference", severity="warning", status="acknowledged",
                  detail="Packet retry spike lasted 38 seconds on channel 6; technician switched gateway to channel 36.",
                  opened_at=ago(now, minutes=90), acknowledged_at=ago(now, minutes=89), assigned_to_user_id=3,
                  notes="Monitoring channel 36 stability until noon.", leds_snapshot=ok_leds,
                  suggested_fix="Keep on 5 GHz channel 36 and verify RSSI stays above -60 dBm."),
            Alert(id=811, room_id="S04", incident_id=45, title="Projector standby wake delay", severity="warning", status="resolved",
                  detail="Projector took 19 seconds to answer after morning wake-on-LAN; recovered automatically.",
                  opened_at=ago(now, minutes=180), resolved_at=ago(now, minutes=177), assigned_to_user_id=1, resolved_by_user_id=1,
                  notes="Lamp warm-up threshold adjusted to 25 s.", leds_snapshot=ok_leds,
                  suggested_fix="Resolved — no further action."),
        ])

        # ---- Commands --------------------------------------------------------------------
        db.add_all([
            Command(id=891, action="retest_projector", issued_by_user_id=1, issued_by_name="Karim Benali", issued_at=ago(now, minutes=178),
                    targets=[CommandTarget(room_id="S04", status="confirmed", detail="PJLink reply OK (14 ms)", acked_at=ago(now, minutes=178))]),
            Command(id=890, action="restart_service", issued_by_user_id=3, issued_by_name="Nadia Mansouri", issued_at=ago(now, minutes=88),
                    targets=[CommandTarget(room_id="A04", status="confirmed", detail="projolink-cast restarted in 3.2 s", acked_at=ago(now, minutes=88))]),
            Command(id=889, action="retest_internet", issued_by_user_id=1, issued_by_name="Karim Benali", issued_at=ago(now, minutes=9),
                    targets=[CommandTarget(room_id="B04", status="failed", detail="DNS lookup timed out on 10.42.0.1", acked_at=ago(now, minutes=9))]),
        ])

        # ---- Audit log ---------------------------------------------------------------------
        audit_rows = [
            (306, 1, "Karim Benali", "Signed in to ProjoLink console", "—", 2, "Success", False, None),
            (305, 2, "Rania Zebiri", "Viewed pilot evaluation report", "ALL", 25, "Success", False, None),
            (304, 1, "Karim Benali", "Re-run Internet test", "B04", 9, "Failed", False, None),
            (303, 3, "Nadia Mansouri", "Acknowledge alert ALT-918", "A04", 89, "Success", False, None),
            (302, 1, "Karim Benali", "Override live session lock · Reboot gateway", "A01", 1100, "Success", True,
             "Instructor requested immediate reboot for frozen HDMI bridge"),
            (301, 4, "Yacine Haddad", "Update gateway firmware to v2.4.1", "C03", 1310, "Success", False, None),
            (300, 3, "Nadia Mansouri", "Attempted Reboot gateway (session active)", "S01", 4400, "Blocked", False, None),
        ]
        for aid, uid, name, what, room, minutes, result, override, reason in audit_rows:
            db.add(AuditLog(id=aid, at=ago(now, minutes=minutes), user_id=uid, actor_name=name, action=what,
                            room_ref=room, result=result, is_override=override, reason=reason, meta={}))

        # ---- Settings ----------------------------------------------------------------------
        cfg = await db.get(SystemSettings, 1) or SystemSettings(id=1)
        cfg.heartbeat_timeout_sec, cfg.internet_test_period_sec, cfg.escalate_after_min = 90, 60, 15
        cfg.email_enabled = True
        cfg.email_recipients = ["karim.benali@univ-constantine2.dz", "noc-av@univ-constantine2.dz"]
        cfg.broker_host, cfg.broker_port, cfg.broker_tls = "mqtt.campus-av.local", 8883, True
        db.add(cfg)

        await db.commit()

        # Move identity sequences past the explicit ids we inserted.
        for table in ("roles", "users", "incidents", "alerts", "commands", "audit_log", "gateways",
                      "room_events", "room_state_changes", "incident_timeline", "user_tokens"):
            await db.execute(text(
                f"select setval(pg_get_serial_sequence('{S}.{table}', 'id'), "
                f"greatest((select coalesce(max(id), 0) from {S}.{table}), 1))"
            ))
        await db.commit()


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--reset", action="store_true", help="truncate all ProjoLink tables first")
    args = parser.parse_args()
    if args.reset:
        async with SessionLocal() as db:
            await reset(db)
    await seed()
    await engine.dispose()
    print("Seed complete: 4 buildings, 40 rooms, 12 accounts, 4 alerts, 8 incidents, 3 commands.")
    print(f"Sign in as karim.benali@univ-constantine2.dz / {SEED_PASSWORD}  (every active seed account uses this password)")


if __name__ == "__main__":
    asyncio.run(main())
