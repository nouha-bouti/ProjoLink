from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.deps import require
from app.core.security import new_token, utcnow
from app.db.session import get_db
from app.models import Alert, Building, Room, RoomEvent, RoomState, User
from app.mqtt import topics
from app.mqtt.bridge import bridge
from app.realtime.hub import hub
from app.schemas.common import Message
from app.schemas.rooms import (
    BuildingIn, BuildingOut, RoomCreate, RoomEventOut, RoomOut, RoomUpdate, TeacherLink, TimelineBlock,
)
from app.services import state_engine
from app.services.audit import audit
from app.services.rooms import get_room, list_rooms, timeline_24h
from app.services.serializers import room_out
from app.services.state_engine import FAULT_VALUES

router = APIRouter(tags=["rooms"])
viewer = require("viewDashboard")


@router.get("/buildings", response_model=list[BuildingOut])
async def buildings(_: User = Depends(viewer), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Building).order_by(Building.sort_order, Building.id))).scalars().all()
    floors = (await db.execute(select(Room.building_id, Room.floor, func.count()).group_by(Room.building_id, Room.floor))).all()
    by_b: dict[str, dict[int, int]] = {}
    for b_id, floor, n in floors:
        by_b.setdefault(b_id, {})[floor] = n
    return [BuildingOut(id=b.id, name=b.name, floors=sorted(by_b.get(b.id, {})),
                        room_count=sum(by_b.get(b.id, {}).values())) for b in rows]


@router.post("/buildings", response_model=BuildingOut, status_code=201)
async def create_building(body: BuildingIn, me: User = Depends(require("manageRooms")), db: AsyncSession = Depends(get_db)):
    if await db.get(Building, body.id.upper()):
        raise HTTPException(409, "Building already exists.")
    db.add(Building(id=body.id.upper(), name=body.name, sort_order=body.sort_order))
    audit(db, me, f"Created building {body.id.upper()} ({body.name})")
    await db.commit()
    return BuildingOut(id=body.id.upper(), name=body.name, floors=[], room_count=0)


@router.get("/rooms", response_model=list[RoomOut])
async def rooms(building: str | None = None, floor: int | None = None, _: User = Depends(viewer),
                db: AsyncSession = Depends(get_db)):
    return [room_out(r) for r in await list_rooms(db, building, floor)]


@router.get("/rooms/{room_id}", response_model=RoomOut)
async def room_detail(room_id: str, _: User = Depends(viewer), db: AsyncSession = Depends(get_db)):
    return room_out(await get_room(db, room_id))


@router.get("/rooms/{room_id}/events", response_model=list[RoomEventOut])
async def room_events(room_id: str, limit: int = 20, _: User = Depends(viewer), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(RoomEvent).where(RoomEvent.room_id == room_id.upper())
                             .order_by(RoomEvent.at.desc()).limit(min(limit, 200)))).scalars().all()
    return rows


@router.get("/rooms/{room_id}/timeline", response_model=list[TimelineBlock])
async def room_timeline(room_id: str, _: User = Depends(viewer), db: AsyncSession = Depends(get_db)):
    return await timeline_24h(db, await get_room(db, room_id))


@router.post("/rooms", response_model=RoomOut, status_code=201)
async def create_room(body: RoomCreate, me: User = Depends(require("manageRooms")), db: AsyncSession = Depends(get_db)):
    if await db.get(Room, body.id):
        raise HTTPException(409, f"Room {body.id} already exists.")
    if not await db.get(Building, body.building_id):
        raise HTTPException(422, "Unknown building.")
    room = Room(
        id=body.id, name=body.name or f"Room {body.id}", building_id=body.building_id, floor=body.floor,
        map_x=body.map_pos.x, map_y=body.map_pos.y, map_w=body.map_pos.w, map_h=body.map_pos.h,
        projector_model=body.projector_model, connection_mode=body.connection_mode,
        pjlink_supported=body.pjlink_supported, wifi_ssid=body.wifi_ssid or f"Campus-Proj-{body.id}",
        public_token=new_token(),
    )
    room.state = RoomState(room_id=body.id, last_payload={})
    db.add(room)
    audit(db, me, f"Registered room {room.id}", room.id)
    await db.commit()
    room = await get_room(db, room.id)
    out = room_out(room)
    await hub.broadcast("room.updated", out)
    return out


@router.patch("/rooms/{room_id}", response_model=RoomOut)
async def update_room(room_id: str, body: RoomUpdate, me: User = Depends(require("manageRooms")),
                      db: AsyncSession = Depends(get_db)):
    room = await get_room(db, room_id)
    data = body.model_dump(exclude_unset=True)
    if "map_pos" in data and body.map_pos:
        room.map_x, room.map_y, room.map_w, room.map_h = body.map_pos.x, body.map_pos.y, body.map_pos.w, body.map_pos.h
        data.pop("map_pos")
    for k, v in data.items():
        setattr(room, k, v)
    audit(db, me, f"Edited room {room.id} ({', '.join(body.model_dump(exclude_unset=True)) or 'no changes'})", room.id)
    await db.commit()
    out = room_out(room)
    await hub.broadcast("room.updated", out)
    return out


@router.delete("/rooms/{room_id}", response_model=Message)
async def delete_room(room_id: str, me: User = Depends(require("manageRooms")), db: AsyncSession = Depends(get_db)):
    room = await get_room(db, room_id)
    await db.delete(room)
    audit(db, me, f"Deleted room {room_id.upper()}", room_id.upper())
    await db.commit()
    await hub.broadcast("room.deleted", {"id": room_id.upper()})
    return Message(detail=f"Room {room_id.upper()} deleted.")


@router.post("/rooms/{room_id}/diagnostics", response_model=Message)
async def run_diagnostics(room_id: str, me: User = Depends(require("sendCommands")), db: AsyncSession = Depends(get_db)):
    room = await get_room(db, room_id)
    ok = await bridge.publish(topics.room_cmd(room.id), {"id": 0, "action": "run_diagnostics", "issued_at": utcnow().isoformat()})
    db.add(RoomEvent(room_id=room.id, at=utcnow(), kind="command", title=f"Live diagnostics executed by {me.name}"))
    audit(db, me, "Run live diagnostics", room.id, "Success" if ok else "Failed")
    await db.commit()
    if not ok:
        raise HTTPException(503, "Broker offline: diagnostics not sent.")
    return Message(detail="Diagnostics requested; results arrive on the live feed.")


@router.post("/rooms/{room_id}/resolve", response_model=RoomOut)
async def resolve_room(room_id: str, me: User = Depends(require("acknowledgeAlerts")), db: AsyncSession = Depends(get_db)):
    """'Mark resolved': clears faulted LEDs, closes incidents/alerts, asks the gateway to re-test.
    If the fault is real, the next gateway report re-opens it."""
    room = await state_engine.get_room_with_state(db, room_id.upper())
    if room is None:
        raise HTTPException(404, "Room not found.")
    st = room.state
    changes = {c: "ok" for c, f in state_engine.LED_FIELDS.items()
               if c != "session" and getattr(st, f) in FAULT_VALUES}
    now = utcnow()
    await state_engine.apply_changes(db, room, changes, source="manual", actor_name=me.name, at=now)
    # Alerts with no incident (e.g. teacher reports) are closed too.
    for a in (await db.execute(select(Alert).where(Alert.room_id == room.id, Alert.status != "resolved"))).unique().scalars():
        a.status, a.resolved_at, a.resolved_by_user_id = "resolved", now, me.id
    db.add(RoomEvent(room_id=room.id, at=now, kind="recovery", title=f"Marked resolved by {me.name}"))
    audit(db, me, "Marked room fault resolved", room.id)
    await db.commit()
    for action in ("retest_projector", "retest_internet"):
        await bridge.publish(topics.room_cmd(room.id), {"id": 0, "action": action, "issued_at": now.isoformat()})
    await state_engine.publish_room(room)
    return room_out(room)


@router.get("/rooms/{room_id}/teacher-link", response_model=TeacherLink)
async def teacher_link(room_id: str, _: User = Depends(require("manageRooms")), db: AsyncSession = Depends(get_db)):
    room = await get_room(db, room_id)
    return TeacherLink(room_id=room.id, token=room.public_token, url=f"{settings.FRONTEND_URL}/t/{room.public_token}")


@router.post("/rooms/{room_id}/teacher-link/rotate", response_model=TeacherLink)
async def rotate_teacher_link(room_id: str, me: User = Depends(require("manageRooms")), db: AsyncSession = Depends(get_db)):
    room = await get_room(db, room_id)
    room.public_token = new_token()
    audit(db, me, "Rotated teacher QR link", room.id)
    await db.commit()
    return TeacherLink(room_id=room.id, token=room.public_token, url=f"{settings.FRONTEND_URL}/t/{room.public_token}")
