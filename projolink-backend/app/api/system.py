"""Settings, provisioning (install wizard + compatibility check), public teacher page, health."""

import asyncio
import hashlib
import ssl
import time

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.deps import get_current_user, require
from app.core.security import utcnow
from app.db.session import get_db
from app.models import Alert, CompatibilityRun, Gateway, Room, TeacherReport, User
from app.mqtt import topics
from app.mqtt.bridge import bridge
from app.realtime.hub import hub
from app.schemas.monitoring import (
    ClaimIn, CompatRunIn, CompatRunOut, GatewayOut, SettingsOut, SettingsPatch, TeacherReportIn, TeacherRoomOut,
    TestResult,
)
from app.schemas.common import Leds, Message
from app.services.audit import audit
from app.services.email import send_email
from app.services.rooms import get_room
from app.services.serializers import alert_out
from app.services.settings_service import get_system_settings
from app.services.state_engine import notify_alerts

router = APIRouter(tags=["system"])
public = APIRouter(prefix="/public", tags=["public"])

COMPAT_FIX_HINTS = {
    "uplink": "Verify the VLAN patch cable on the floor distribution switch.",
    "port8883": "Ask IT to open outbound TCP port 8883 from the Classroom VLAN.",
    "projnet": "Assign a static IP or enable Wi-Fi client mode in the projector menu.",
    "pjlink": "Enable PJLink Class 1 in projector network settings.",
}


# ---- Settings --------------------------------------------------------------------

@router.get("/settings", response_model=SettingsOut)
async def get_settings_route(_: User = Depends(require("viewDashboard")), db: AsyncSession = Depends(get_db)):
    return await get_system_settings(db)


@router.patch("/settings", response_model=SettingsOut)
async def patch_settings(body: SettingsPatch, me: User = Depends(require("manageAccounts")), db: AsyncSession = Depends(get_db)):
    cfg = await get_system_settings(db)
    changed = body.model_dump(exclude_unset=True)
    for k, v in changed.items():
        setattr(cfg, k, v)
    cfg.updated_at, cfg.updated_by_user_id = utcnow(), me.id
    audit(db, me, f"Updated system settings ({', '.join(changed) or 'no changes'})", "ALL")
    await db.commit()
    # Push detection timers to every gateway (retained so rebooted gateways get them too).
    await bridge.publish(topics.config_topic(), {
        "heartbeat_timeout_sec": cfg.heartbeat_timeout_sec,
        "internet_test_period_sec": cfg.internet_test_period_sec,
    }, retain=True)
    return cfg


@router.post("/settings/test-smtp", response_model=TestResult)
async def test_smtp(me: User = Depends(require("manageAccounts"))):
    t0 = time.perf_counter()
    try:
        await send_email([me.email], "ProjoLink SMTP test", "If you can read this, alert e-mails will work.")
    except Exception as exc:  # noqa: BLE001
        return TestResult(ok=False, detail=f"SMTP failed: {exc}")
    return TestResult(ok=True, detail=f"SMTP test e-mail delivered to {me.first_name} ({int((time.perf_counter() - t0) * 1000)} ms)")


@router.post("/settings/test-broker", response_model=TestResult)
async def test_broker(_: User = Depends(require("manageAccounts")), db: AsyncSession = Depends(get_db)):
    cfg = await get_system_settings(db)
    t0 = time.perf_counter()
    try:
        ctx = ssl.create_default_context() if cfg.broker_tls else None
        conn = asyncio.open_connection(cfg.broker_host, cfg.broker_port, ssl=ctx)
        _, writer = await asyncio.wait_for(conn, timeout=5)
        writer.close()
        await writer.wait_closed()
    except Exception as exc:  # noqa: BLE001
        return TestResult(ok=False, detail=f"Cannot reach {cfg.broker_host}:{cfg.broker_port}: {exc}")
    kind = "TLS handshake" if cfg.broker_tls else "TCP connect"
    return TestResult(ok=True, detail=f"{kind} OK on port {cfg.broker_port} ({int((time.perf_counter() - t0) * 1000)} ms)")


# ---- Provisioning: install wizard -------------------------------------------------

@router.get("/provisioning/gateways", response_model=list[GatewayOut])
async def gateways(status: str | None = "discovered", _: User = Depends(require("manageRooms")),
                   db: AsyncSession = Depends(get_db)):
    q = select(Gateway).order_by(Gateway.last_seen_at.desc().nulls_last())
    if status:
        q = q.where(Gateway.status == status)
    return (await db.execute(q)).scalars().all()


@router.post("/provisioning/claim", response_model=GatewayOut)
async def claim_gateway(body: ClaimIn, me: User = Depends(require("manageRooms")), db: AsyncSession = Depends(get_db)):
    gw = (await db.execute(select(Gateway).where(Gateway.mac == body.mac.lower()))).scalar_one_or_none()
    if gw is None:
        raise HTTPException(404, "Gateway not discovered yet. Power it on and wait for the announce message.")
    room = await get_room(db, body.room_id)
    previous = (await db.execute(select(Gateway).where(Gateway.room_id == room.id))).scalar_one_or_none()
    if previous and previous.id != gw.id:
        previous.room_id, previous.status = None, "retired"
        await db.flush()
    gw.room_id, gw.status, gw.claimed_at = room.id, "claimed", utcnow()
    audit(db, me, f"Claimed gateway {gw.mac} for room {room.id}", room.id)
    await db.commit()
    await bridge.publish(topics.provision_assign(gw.mac), {"room_id": room.id}, retain=True)
    return gw


@router.post("/compatibility-runs", response_model=CompatRunOut, status_code=201)
async def start_compat_run(body: CompatRunIn, me: User = Depends(require("manageRooms")), db: AsyncSession = Depends(get_db)):
    mac = body.gateway_mac
    if not mac and body.room_id:
        room = await get_room(db, body.room_id)
        mac = room.gateway.mac if room.gateway else None
    if not mac:
        raise HTTPException(422, "Give gateway_mac, or a room_id whose gateway is claimed.")
    run = CompatibilityRun(target_label=body.target_label, gateway_mac=mac.lower(), room_id=body.room_id,
                           requested_by_user_id=me.id, checks=list(body.checks), status="running",
                           results={}, started_at=utcnow())
    db.add(run)
    audit(db, me, f"Started compatibility check for {body.target_label}", body.room_id or "—")
    await db.flush()
    ok = await bridge.publish(topics.provision_check(mac), {"run_id": run.id, "checks": run.checks,
                                                           "simulate_fail": body.simulate_fail})
    if not ok:
        run.status, run.finished_at = "fail", utcnow()
        run.results = {"broker": {"status": "fail", "detail": "Broker offline"}}
    await db.commit()
    return run


@router.get("/compatibility-runs/{run_id}", response_model=CompatRunOut)
async def get_compat_run(run_id: int, _: User = Depends(require("manageRooms")), db: AsyncSession = Depends(get_db)):
    run = await db.get(CompatibilityRun, run_id)
    if run is None:
        raise HTTPException(404, "Run not found.")
    for check, res in (run.results or {}).items():
        if isinstance(res, dict) and res.get("status") == "fail":
            res.setdefault("fixHint", COMPAT_FIX_HINTS.get(check))
    return run


# ---- Public teacher page (no login) ---------------------------------------------------

_last_report: dict[str, float] = {}
REPORT_COOLDOWN_SEC = 120


async def _room_by_token(db: AsyncSession, token: str) -> Room:
    room = (await db.execute(select(Room).where(Room.public_token == token))).unique().scalar_one_or_none()
    if room is None or not room.is_active:
        raise HTTPException(404, "Unknown room link.")
    return room


@public.get("/rooms/{token}", response_model=TeacherRoomOut)
async def teacher_room(token: str, db: AsyncSession = Depends(get_db)):
    room = await _room_by_token(db, token)
    leds = room.state.leds() if room.state else {"gateway": "ok", "internet": "ok", "projector": "ok", "session": "idle"}
    if "fault" in (leds["gateway"], leds["projector"]):
        text_ = "The projector link has a problem. IT has been notified."
    elif leds["internet"] == "fault":
        text_ = "Local projection works, but campus Internet is down."
    else:
        text_ = "Everything is ready. Connect to the Wi-Fi below to start presenting."
    return TeacherRoomOut(room_id=room.id, room_name=room.name, building_name=room.building.name,
                          wifi_ssid=room.wifi_ssid, leds=Leds(**leds), status_text=text_)


@public.post("/rooms/{token}/report", response_model=Message, status_code=201)
async def teacher_report(token: str, body: TeacherReportIn, request: Request, db: AsyncSession = Depends(get_db)):
    room = await _room_by_token(db, token)
    ip = request.client.host if request.client else "?"
    key = f"{ip}:{room.id}"
    now = time.monotonic()
    if now - _last_report.get(key, 0) < REPORT_COOLDOWN_SEC:
        raise HTTPException(429, "Thanks, your report was already received. IT is on it.")
    _last_report[key] = now

    leds = room.state.leds() if room.state else {"gateway": "ok", "internet": "ok", "projector": "ok", "session": "idle"}
    alert = Alert(
        room_id=room.id, source="teacher", title="Teacher reported a problem via QR page",
        detail=f'Instructor in room {room.id} tapped "Report a problem".' + (f" Message: {body.message[:500]}" if body.message else ""),
        severity="critical", status="active", opened_at=utcnow(), notes="", leds_snapshot=leds,
        suggested_fix="Contact the room or run an immediate PJLink and network probe.",
    )
    db.add(alert)
    await db.flush()
    db.add(TeacherReport(room_id=room.id, alert_id=alert.id, message=body.message,
                         ip_hash=hashlib.sha256(ip.encode()).hexdigest()[:16]))
    audit(db, None, f"Teacher problem report (ALT-{alert.id})", room.id, actor_name="Teacher (QR page)")
    await db.commit()
    await notify_alerts(db, room, [alert])
    await hub.broadcast("alert.created", alert_out(alert))
    return Message(detail="Thanks! IT has been notified and will come to your room.")


# ---- Health ------------------------------------------------------------------------------

@router.get("/health")
async def health(db: AsyncSession = Depends(get_db)):
    db_ok = True
    try:
        await db.execute(text("select 1"))
    except Exception:  # noqa: BLE001
        db_ok = False
    return {
        "status": "ok" if db_ok else "degraded",
        "database": db_ok,
        "broker": bridge.connected,
        "lastMqttMessageAt": bridge.last_message_at,
        "serverTime": utcnow(),
    }


@router.get("/me/permissions-check")
async def permissions_check(user: User = Depends(get_current_user)):
    """Handy for the UI: what can I do?"""
    return {"permissions": user.permissions, "allRooms": user.all_rooms}