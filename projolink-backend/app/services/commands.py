from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import room_in_scope
from app.core.security import utcnow
from app.models import Command, CommandTarget, Room, RoomEvent, User
from app.mqtt import topics
from app.mqtt.bridge import bridge
from app.realtime.hub import hub
from app.services.audit import audit
from app.services.serializers import ACTION_LABELS, command_out

DESTRUCTIVE = {"restart_service", "reboot_gateway"}  # blocked while a presentation is live


async def _block(db: AsyncSession, user: User, what: str, rooms: str, code: int, message: str):
    audit(db, user, what, rooms, "Blocked")
    await db.commit()
    raise HTTPException(code, message)


async def dispatch(db: AsyncSession, user: User, room_ids: list[str], action: str, override_reason: str | None):
    label = ACTION_LABELS[action]
    room_ids = sorted({r.upper() for r in room_ids})
    if not room_ids:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Select at least one room.")
    joined = ", ".join(room_ids)

    if not user.can("sendCommands"):
        await _block(db, user, f"Blocked command · {label} (no sendCommands permission)", joined,
                     status.HTTP_403_FORBIDDEN, f"{user.role.base_role} accounts cannot publish commands to classroom gateways.")

    rooms = (await db.execute(select(Room).where(Room.id.in_(room_ids)))).unique().scalars().all()
    found = {r.id for r in rooms}
    missing = [r for r in room_ids if r not in found]
    if missing:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"Unknown room(s): {', '.join(missing)}")

    out_of_scope = [r.id for r in rooms if not room_in_scope(user, r.id, r.building_id)]
    if out_of_scope:
        await _block(db, user, f"Blocked out-of-scope command · {label}", ", ".join(out_of_scope),
                     status.HTTP_403_FORBIDDEN, f"Room {', '.join(out_of_scope)} is outside your assigned room scope.")

    live = [r.id for r in rooms if r.state and r.state.session_led == "active"]
    use_override = False
    if action in DESTRUCTIVE and live:
        if not override_reason or not override_reason.strip():
            await _block(db, user, f"Attempted {label} (session active)", ", ".join(live),
                         status.HTTP_409_CONFLICT, f"Presentation in progress in {', '.join(live)}. Give an override reason.")
        if not user.can("overrideBlockedCommands"):
            await _block(db, user, f"Blocked override · {label}", ", ".join(live),
                         status.HTTP_403_FORBIDDEN, f"{user.role.base_role} role cannot override live classroom session locks.")
        use_override = True

    now = utcnow()
    cmd = Command(
        action=action,
        issued_by_user_id=user.id,
        issued_by_name=user.name,
        issued_at=now,
        override_used=use_override,
        override_reason=override_reason if use_override else None,
        targets=[CommandTarget(room_id=rid, status="sent", detail="Dispatched via MQTT") for rid in room_ids],
    )
    db.add(cmd)
    for rid in room_ids:
        db.add(RoomEvent(room_id=rid, at=now, kind="command", title=f"{label} sent by {user.name}"))
    audit(db, user, f"Override live session lock · {label}" if use_override else label, joined, "Success",
          is_override=use_override, reason=override_reason if use_override else None)
    await db.flush()

    for target in cmd.targets:
        ok = await bridge.publish(topics.room_cmd(target.room_id),
                                  {"id": cmd.id, "action": action, "issued_at": now.isoformat(),
                                   # the gateway refuses restart/reboot during a session unless this is true
                                   "override": use_override})
        if not ok:
            target.status = "failed"
            target.detail = "Broker offline: command not delivered"
    await db.commit()

    out = command_out(cmd)
    await hub.broadcast("command.created", out)
    return out
