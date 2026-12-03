"""Rooms and buildings: registry, live state, 24 h timeline, manual actions on a room."""

from __future__ import annotations

from datetime import timedelta
from zoneinfo import ZoneInfo

from app.core.config import settings
from app.core.errors import Conflict, NotFound, ServiceUnavailable, Unprocessable
from app.core.security import new_token, utcnow
from app.domain.leds import FAULT_VALUES, LED_FIELDS
from app.models import Building, Room, RoomEvent, RoomState, User
from app.mqtt import topics
from app.mqtt.bridge import bridge
from app.realtime.hub import hub
from app.repositories import (
    AlertRepository, BuildingRepository, RoomEventRepository, RoomRepository, RoomStateChangeRepository,
)
from app.schemas.common import Message
from app.schemas.rooms import BuildingIn, BuildingOut, RoomCreate, RoomOut, RoomUpdate, TeacherLink, TimelineBlock
from app.services import state_engine
from app.services.audit import audit
from app.services.base import Service
from app.services.serializers import room_out

TZ = ZoneInfo(settings.APP_TIMEZONE)


class RoomService(Service):
    def __init__(self, db):
        super().__init__(db)
        self.rooms = RoomRepository(db)
        self.buildings = BuildingRepository(db)
        self.events = RoomEventRepository(db)

    # ---- buildings -------------------------------------------------------------------------
    async def list_buildings(self) -> list[BuildingOut]:
        rows = await self.buildings.list_ordered()
        by_b: dict[str, dict[int, int]] = {}
        for b_id, floor, n in await self.buildings.room_counts_by_floor():
            by_b.setdefault(b_id, {})[floor] = n
        return [BuildingOut(id=b.id, name=b.name, floors=sorted(by_b.get(b.id, {})),
                            room_count=sum(by_b.get(b.id, {}).values())) for b in rows]

    async def create_building(self, me: User, body: BuildingIn) -> BuildingOut:
        if await self.buildings.get(body.id.upper()):
            raise Conflict("Building already exists.")
        self.buildings.add(Building(id=body.id.upper(), name=body.name, sort_order=body.sort_order))
        audit(self.db, me, f"Created building {body.id.upper()} ({body.name})")
        await self.db.commit()
        return BuildingOut(id=body.id.upper(), name=body.name, floors=[], room_count=0)

    # ---- rooms ---------------------------------------------------------------------------------
    async def get(self, room_id: str) -> Room:
        room = await self.rooms.by_id(room_id.upper())
        if room is None:
            raise NotFound(f"Room {room_id} not found.")
        return room

    async def list(self, building: str | None = None, floor: int | None = None) -> list[Room]:
        return await self.rooms.list_active(building, floor)

    async def recent_events(self, room_id: str, limit: int) -> list[RoomEvent]:
        return await self.events.recent(room_id.upper(), min(limit, 200))

    async def create(self, me: User, body: RoomCreate) -> RoomOut:
        if await self.rooms.get(body.id):
            raise Conflict(f"Room {body.id} already exists.")
        if not await self.buildings.get(body.building_id):
            raise Unprocessable("Unknown building.")
        room = Room(
            id=body.id, name=body.name or f"Room {body.id}", building_id=body.building_id, floor=body.floor,
            map_x=body.map_pos.x, map_y=body.map_pos.y, map_w=body.map_pos.w, map_h=body.map_pos.h,
            projector_model=body.projector_model, connection_mode=body.connection_mode,
            pjlink_supported=body.pjlink_supported, wifi_ssid=body.wifi_ssid or f"Campus-Proj-{body.id}",
            public_token=new_token(),
        )
        room.state = RoomState(room_id=body.id, last_payload={})
        self.rooms.add(room)
        audit(self.db, me, f"Registered room {room.id}", room.id)
        await self.db.commit()
        out = room_out(await self.get(room.id))
        await hub.broadcast("room.updated", out)
        return out

    async def update(self, me: User, room_id: str, body: RoomUpdate) -> RoomOut:
        room = await self.get(room_id)
        data = body.model_dump(exclude_unset=True)
        if "map_pos" in data and body.map_pos:
            room.map_x, room.map_y, room.map_w, room.map_h = body.map_pos.x, body.map_pos.y, body.map_pos.w, body.map_pos.h
            data.pop("map_pos")
        for k, v in data.items():
            setattr(room, k, v)
        audit(self.db, me, f"Edited room {room.id} ({', '.join(body.model_dump(exclude_unset=True)) or 'no changes'})", room.id)
        await self.db.commit()
        out = room_out(room)
        await hub.broadcast("room.updated", out)
        return out

    async def delete(self, me: User, room_id: str) -> Message:
        room = await self.get(room_id)
        await self.rooms.delete(room)
        audit(self.db, me, f"Deleted room {room_id.upper()}", room_id.upper())
        await self.db.commit()
        await hub.broadcast("room.deleted", {"id": room_id.upper()})
        return Message(detail=f"Room {room_id.upper()} deleted.")

    # ---- actions on a room --------------------------------------------------------------------
    async def run_diagnostics(self, me: User, room_id: str) -> Message:
        room = await self.get(room_id)
        ok = await bridge.publish(topics.room_cmd(room.id), {"id": 0, "action": "run_diagnostics", "issued_at": utcnow().isoformat()})
        self.events.add(RoomEvent(room_id=room.id, at=utcnow(), kind="command", title=f"Live diagnostics executed by {me.name}"))
        audit(self.db, me, "Run live diagnostics", room.id, "Success" if ok else "Failed")
        await self.db.commit()
        if not ok:
            raise ServiceUnavailable("Broker offline: diagnostics not sent.")
        return Message(detail="Diagnostics requested; results arrive on the live feed.")

    async def mark_resolved(self, me: User, room_id: str) -> RoomOut:
        """'Mark resolved': clears faulted LEDs, closes incidents/alerts, asks the gateway to re-test.
        If the fault is real, the next gateway report re-opens it."""
        room = await self.rooms.with_state(room_id.upper())
        if room is None:
            raise NotFound("Room not found.")
        st = room.state
        changes = {c: "ok" for c, f in LED_FIELDS.items() if c != "session" and getattr(st, f) in FAULT_VALUES}
        now = utcnow()
        await state_engine.apply_changes(self.db, room, changes, source="manual", actor_name=me.name, at=now)
        # Alerts with no incident (e.g. teacher reports) are closed too.
        for a in await AlertRepository(self.db).unresolved_for_room(room.id):
            a.status, a.resolved_at, a.resolved_by_user_id = "resolved", now, me.id
        self.events.add(RoomEvent(room_id=room.id, at=now, kind="recovery", title=f"Marked resolved by {me.name}"))
        audit(self.db, me, "Marked room fault resolved", room.id)
        await self.db.commit()
        for action in ("retest_projector", "retest_internet"):
            await bridge.publish(topics.room_cmd(room.id), {"id": 0, "action": action, "issued_at": now.isoformat()})
        await state_engine.publish_room(room)
        return room_out(room)

    # ---- teacher QR link -----------------------------------------------------------------------
    @staticmethod
    def _teacher_link(room: Room) -> TeacherLink:
        return TeacherLink(room_id=room.id, token=room.public_token, url=f"{settings.FRONTEND_URL}/t/{room.public_token}")

    async def teacher_link(self, room_id: str) -> TeacherLink:
        return self._teacher_link(await self.get(room_id))

    async def rotate_teacher_link(self, me: User, room_id: str) -> TeacherLink:
        room = await self.get(room_id)
        room.public_token = new_token()
        audit(self.db, me, "Rotated teacher QR link", room.id)
        await self.db.commit()
        return self._teacher_link(room)

    # ---- 24 h timeline ---------------------------------------------------------------------------
    async def timeline_24h(self, room: Room) -> list[TimelineBlock]:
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
        changes = await RoomStateChangeRepository(self.db).since(
            room.id, start, ("gateway", "internet", "projector", "session"))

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
