"""Background loops started in the FastAPI lifespan (single process)."""

import asyncio
import logging
from datetime import timedelta

from app.core.config import settings
from app.core.security import utcnow
from app.db.session import SessionLocal
from app.models import IncidentTimeline
from app.repositories import AlertRepository, RoomRepository, SettingsRepository
from app.services import state_engine
from app.services.commands import CommandService
from app.services.email import send_email_background
from app.services.provisioning import ProvisioningService

log = logging.getLogger("projolink.jobs")


async def heartbeat_watchdog() -> None:
    """Gateway LED -> fault when no message for heartbeat_timeout_sec. Rooms never seen are skipped."""
    async with SessionLocal() as db:
        cfg = await SettingsRepository(db).current()
        cutoff = utcnow() - timedelta(seconds=cfg.heartbeat_timeout_sec)
        for room_id in await RoomRepository(db).stale_gateway_ids(cutoff):
            room = await state_engine.get_room_with_state(db, room_id)
            await state_engine.mark_gateway_offline(db, room, source="watchdog",
                                                    fault_started_at=room.state.last_heartbeat_at)


async def command_timeouts() -> None:
    async with SessionLocal() as db:
        await CommandService(db).fail_unanswered()
        await ProvisioningService(db).time_out_runs()


async def escalate_alerts() -> None:
    async with SessionLocal() as db:
        cfg = await SettingsRepository(db).current()
        cutoff = utcnow() - timedelta(minutes=cfg.escalate_after_min)
        rooms = RoomRepository(db)
        alerts = await AlertRepository(db).to_escalate(cutoff)
        for a in alerts:
            a.escalated_at = utcnow()
            if a.incident_id:
                db.add(IncidentTimeline(incident_id=a.incident_id, at=a.escalated_at,
                                        label=f"Escalated: unacknowledged after {cfg.escalate_after_min} min", kind="info"))
            if cfg.email_enabled and cfg.email_recipients:
                room = await rooms.get(a.room_id)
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
