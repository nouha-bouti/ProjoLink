from datetime import timedelta
from zoneinfo import ZoneInfo

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import utcnow
from app.models import Room, RoomStateChange
from app.schemas.rooms import TimelineBlock

TZ = ZoneInfo(settings.APP_TIMEZONE)


async def get_room(db: AsyncSession, room_id: str) -> Room:
    room = (await db.execute(select(Room).where(Room.id == room_id.upper()))).unique().scalar_one_or_none()
    if room is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"Room {room_id} not found.")
    return room


async def list_rooms(db: AsyncSession, building: str | None = None, floor: int | None = None) -> list[Room]:
    q = select(Room).where(Room.is_active.is_(True)).order_by(Room.building_id, Room.floor, Room.id)
    if building:
        q = q.where(Room.building_id == building.upper())
    if floor is not None:
        q = q.where(Room.floor == floor)
    return list((await db.execute(q)).unique().scalars().all())


async def timeline_24h(db: AsyncSession, room: Room) -> list[TimelineBlock]:
    """
    24 hourly blocks ending with the current hour. A component is 'fault' in a block if it was
    in fault at any moment of that hour; session is 'active' if a session ran during that hour.
    Rebuilt from transitions, walking back from the current state.
    """
    now = utcnow()
    end_local = now.astimezone(TZ).replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
    start = (end_local - timedelta(hours=24)).astimezone(now.tzinfo)

    st = room.state
    current = st.leds() if st else {"gateway": "ok", "internet": "ok", "projector": "ok", "session": "idle"}
    changes = (
        await db.execute(
            select(RoomStateChange)
            .where(RoomStateChange.room_id == room.id, RoomStateChange.at >= start,
                   RoomStateChange.component.in_(("gateway", "internet", "projector", "session")))
            .order_by(RoomStateChange.at.desc())
        )
    ).scalars().all()

    # State at window start = current state with every later change reverted.
    state = dict(current)
    for ch in changes:
        state[ch.component] = ch.old_value
    forward = list(reversed(changes))

    bad = {"gateway": "fault", "internet": "fault", "projector": "fault", "session": "active"}
    good = {"gateway": "ok", "internet": "ok", "projector": "ok", "session": "idle"}
    blocks: list[TimelineBlock] = []
    idx = 0
    for h in range(24):
        b_start = start + timedelta(hours=h)
        b_end = b_start + timedelta(hours=1)
        flagged = {c: state[c] == bad[c] for c in bad}
        while idx < len(forward) and forward[idx].at < b_end:
            ch = forward[idx]
            state[ch.component] = ch.new_value
            if ch.new_value == bad[ch.component]:
                flagged[ch.component] = True
            idx += 1
        blocks.append(TimelineBlock(
            hour=b_start.astimezone(TZ).hour,
            start=b_start,
            **{c: (bad[c] if flagged[c] else good[c]) for c in bad},
        ))
    return blocks
