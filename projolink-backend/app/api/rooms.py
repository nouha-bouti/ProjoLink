from fastapi import APIRouter, Depends

from app.api.providers import provide
from app.core.deps import require
from app.models import User
from app.schemas.common import Message
from app.schemas.rooms import (
    BuildingIn, BuildingOut, RoomCreate, RoomEventOut, RoomOut, RoomUpdate, TeacherLink, TimelineBlock,
)
from app.services.rooms import RoomService
from app.services.serializers import room_out

router = APIRouter(tags=["rooms"])
viewer = require("viewDashboard")
Rooms = Depends(provide(RoomService))


@router.get("/buildings", response_model=list[BuildingOut])
async def buildings(_: User = Depends(viewer), svc: RoomService = Rooms):
    return await svc.list_buildings()


@router.post("/buildings", response_model=BuildingOut, status_code=201)
async def create_building(body: BuildingIn, me: User = Depends(require("manageRooms")), svc: RoomService = Rooms):
    return await svc.create_building(me, body)


@router.get("/rooms", response_model=list[RoomOut])
async def rooms(building: str | None = None, floor: int | None = None, _: User = Depends(viewer),
                svc: RoomService = Rooms):
    return [room_out(r) for r in await svc.list(building, floor)]


@router.get("/rooms/{room_id}", response_model=RoomOut)
async def room_detail(room_id: str, _: User = Depends(viewer), svc: RoomService = Rooms):
    return room_out(await svc.get(room_id))


@router.get("/rooms/{room_id}/events", response_model=list[RoomEventOut])
async def room_events(room_id: str, limit: int = 20, _: User = Depends(viewer), svc: RoomService = Rooms):
    return await svc.recent_events(room_id, limit)


@router.get("/rooms/{room_id}/timeline", response_model=list[TimelineBlock])
async def room_timeline(room_id: str, _: User = Depends(viewer), svc: RoomService = Rooms):
    return await svc.timeline_24h(await svc.get(room_id))


@router.post("/rooms", response_model=RoomOut, status_code=201)
async def create_room(body: RoomCreate, me: User = Depends(require("manageRooms")), svc: RoomService = Rooms):
    return await svc.create(me, body)


@router.patch("/rooms/{room_id}", response_model=RoomOut)
async def update_room(room_id: str, body: RoomUpdate, me: User = Depends(require("manageRooms")),
                      svc: RoomService = Rooms):
    return await svc.update(me, room_id, body)


@router.delete("/rooms/{room_id}", response_model=Message)
async def delete_room(room_id: str, me: User = Depends(require("manageRooms")), svc: RoomService = Rooms):
    return await svc.delete(me, room_id)


@router.post("/rooms/{room_id}/diagnostics", response_model=Message)
async def run_diagnostics(room_id: str, me: User = Depends(require("sendCommands")), svc: RoomService = Rooms):
    return await svc.run_diagnostics(me, room_id)


@router.post("/rooms/{room_id}/resolve", response_model=RoomOut)
async def resolve_room(room_id: str, me: User = Depends(require("acknowledgeAlerts")), svc: RoomService = Rooms):
    """'Mark resolved': clears faulted LEDs, closes incidents/alerts, asks the gateway to re-test."""
    return await svc.mark_resolved(me, room_id)


@router.get("/rooms/{room_id}/teacher-link", response_model=TeacherLink)
async def teacher_link(room_id: str, _: User = Depends(require("manageRooms")), svc: RoomService = Rooms):
    return await svc.teacher_link(room_id)


@router.post("/rooms/{room_id}/teacher-link/rotate", response_model=TeacherLink)
async def rotate_teacher_link(room_id: str, me: User = Depends(require("manageRooms")), svc: RoomService = Rooms):
    return await svc.rotate_teacher_link(me, room_id)
