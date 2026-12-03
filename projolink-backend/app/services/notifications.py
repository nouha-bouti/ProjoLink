"""
Observer pattern, server side: after a change is committed, everyone interested is told.

    room / alert change ──► hub.broadcast(...)   → every open console (WebSocket) updates live
                        └─► e-mail recipients    → on-call technicians (if e-mail is enabled)

The state engine and the services call these two functions and do not know who is listening.
"""

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Alert, Room
from app.realtime.hub import hub
from app.repositories import SettingsRepository
from app.services.email import send_email_background
from app.services.serializers import alert_out, room_out


async def publish_room(room: Room, new_alerts: list[Alert] | None = None) -> None:
    """Broadcast after commit."""
    await hub.broadcast("room.updated", room_out(room))
    for alert in new_alerts or []:
        await hub.broadcast("alert.created", alert_out(alert))


async def notify_alerts(db: AsyncSession, room: Room, alerts: list[Alert]) -> None:
    if not alerts:
        return
    cfg = await SettingsRepository(db).current()
    if not cfg.email_enabled or not cfg.email_recipients:
        return
    for a in alerts:
        send_email_background(
            cfg.email_recipients,
            f"[ProjoLink] {a.severity.upper()} · {room.id} · {a.title}",
            f"{a.detail}\n\nSuggested fix: {a.suggested_fix}\n\nRoom: {room.name} ({room.building.name if room.building else room.building_id})",
        )
