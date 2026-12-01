"""Background loops started in the FastAPI lifespan (single process)."""

import asyncio
import logging
from datetime import timedelta

from sqlalchemy import select

from app.core.config import settings
from app.core.security import utcnow
from app.db.session import SessionLocal
from app.models import Alert, Command, CommandTarget, CompatibilityRun, IncidentTimeline, Room, RoomState
from app.realtime.hub import hub
from app.services import state_engine
from app.services.email import send_email_background
from app.services.settings_service import get_system_settings

log = logging.getLogger("projolink.jobs")


async def heartbeat_watchdog() -> None:
    """Gateway LED -> fault when no message for heartbeat_timeout_sec. Rooms never seen are skipped."""
    async with SessionLocal() as db:
        cfg = await get_system_settings(db)
        cutoff = utcnow() - timedelta(seconds=cfg.heartbeat_timeout_sec)
        stale = (
            await db.execute(
                select(RoomState.room_id).where(
                    RoomState.last_heartbeat_at.is_not(None),
                    RoomState.last_heartbeat_at < cutoff,
                    RoomState.gateway_led == "ok",
                )
            )
        ).scalars().all()
        for room_id in stale:
            room = await state_engine.get_room_with_state(db, room_id)
            alerts = await state_engine.apply_changes(
                db, room, {"gateway": "fault"}, source="watchdog", fault_started_at=room.state.last_heartbeat_at
            )
            await db.commit()
            state_engine.remember_gateway(room_id, ok=False)
            await state_engine.notify_alerts(db, room, alerts)
            await state_engine.publish_room(room, alerts)


async def command_timeouts() -> None:
    async with SessionLocal() as db:
        cutoff = utcnow() - timedelta(seconds=settings.COMMAND_ACK_TIMEOUT_SEC)
        rows = (
            await db.execute(
                select(CommandTarget)
                .join(Command, Command.id == CommandTarget.command_id)
                .where(CommandTarget.status == "sent", Command.issued_at < cutoff)
            )
        ).scalars().all()
        for t in rows:
            t.status = "failed"
            t.detail = f"No acknowledgement within {settings.COMMAND_ACK_TIMEOUT_SEC} s"
        if rows:
            await db.commit()
            for t in rows:
                await hub.broadcast("command.updated", {"commandId": t.command_id, "roomId": t.room_id,
                                                         "status": t.status, "detail": t.detail})

        run_cutoff = utcnow() - timedelta(seconds=settings.COMPAT_RUN_TIMEOUT_SEC)
        runs = (await db.execute(select(CompatibilityRun).where(
            CompatibilityRun.status == "running", CompatibilityRun.started_at < run_cutoff))).scalars().all()
        for run in runs:
            run.status = "timeout"
            run.finished_at = utcnow()
        if runs:
            await db.commit()


async def escalate_alerts() -> None:
    async with SessionLocal() as db:
        cfg = await get_system_settings(db)
        cutoff = utcnow() - timedelta(minutes=cfg.escalate_after_min)
        alerts = (
            await db.execute(
                select(Alert).where(Alert.status == "active", Alert.escalated_at.is_(None), Alert.opened_at < cutoff)
            )
        ).unique().scalars().all()
        for a in alerts:
            a.escalated_at = utcnow()
            if a.incident_id:
                db.add(IncidentTimeline(incident_id=a.incident_id, at=a.escalated_at,
                                        label=f"Escalated: unacknowledged after {cfg.escalate_after_min} min", kind="info"))
            if cfg.email_enabled and cfg.email_recipients:
                room = await db.get(Room, a.room_id)
                send_email_background(
                    cfg.email_recipients,
                    f"[ProjoLink] ESCALATION · {a.room_id} · {a.title}",
                    f"Alert ALT-{a.id} in {room.name if room else a.room_id} is still unacknowledged "
                    f"after {cfg.escalate_after_min} minutes.\n\n{a.detail}\n\nSuggested fix: {a.suggested_fix}",
                )
        if alerts:
            await db.commit()


async def _loop(name: str, fn, every_sec: int) -> None:
    while True:
        try:
            await fn()
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001
            log.exception("Job %s failed", name)
        await asyncio.sleep(every_sec)


def start_jobs() -> list[asyncio.Task]:
    tasks = [
        asyncio.create_task(_loop("command_timeouts", command_timeouts, 5)),
        asyncio.create_task(_loop("escalate_alerts", escalate_alerts, 60)),
    ]
    if settings.WATCHDOG_ENABLED:
        tasks.append(asyncio.create_task(_loop("heartbeat_watchdog", heartbeat_watchdog, 5)))
    return tasks
