from __future__ import annotations

from datetime import datetime

from sqlalchemy import func, select

from app.models import Building, Room, RoomEvent, RoomState, RoomStateChange
from app.repositories.base import Repository


class BuildingRepository(Repository[Building]):
    model = Building

    async def list_ordered(self) -> list[Building]:
        return await self._scalars(select(Building).order_by(Building.sort_order, Building.id))

    async def room_counts_by_floor(self) -> list[tuple[str, int, int]]:
        """(building_id, floor, number of rooms) for every floor that has rooms."""
        q = select(Room.building_id, Room.floor, func.count()).group_by(Room.building_id, Room.floor)
        return list((await self.db.execute(q)).all())


class RoomRepository(Repository[Room]):
    model = Room

    async def by_id(self, room_id: str) -> Room | None:
        return await self._one(select(Room).where(Room.id == room_id))

    async def by_public_token(self, token: str) -> Room | None:
        return await self._one(select(Room).where(Room.public_token == token))

    async def by_ids(self, room_ids: list[str]) -> list[Room]:
        return await self._list(select(Room).where(Room.id.in_(room_ids)))

    async def list_active(self, building: str | None = None, floor: int | None = None) -> list[Room]:
        q = select(Room).where(Room.is_active.is_(True)).order_by(Room.building_id, Room.floor, Room.id)
        if building:
            q = q.where(Room.building_id == building.upper())
        if floor is not None:
            q = q.where(Room.floor == floor)
        return await self._list(q)

    async def active_ids(self, building: str | None = None) -> list[str]:
        q = select(Room.id).where(Room.is_active.is_(True))
        if building and building.upper() != "ALL":
            q = q.where(Room.building_id == building.upper())
        return await self._scalars(q)

    async def with_state(self, room_id: str) -> Room | None:
        """Room with a RoomState row, creating an empty state the first time."""
        room = await self.by_id(room_id)
        if room is not None and room.state is None:
            room.state = RoomState(room_id=room.id, last_payload={})
            await self.db.flush()
        return room

    async def stale_gateway_ids(self, cutoff: datetime) -> list[str]:
        """Rooms whose gateway LED is still green but whose last message is older than cutoff."""
        return await self._scalars(select(RoomState.room_id).where(
            RoomState.last_heartbeat_at.is_not(None),
            RoomState.last_heartbeat_at < cutoff,
            RoomState.gateway_led == "ok",
        ))


class RoomEventRepository(Repository[RoomEvent]):
    model = RoomEvent

    async def recent(self, room_id: str, limit: int) -> list[RoomEvent]:
        return await self._scalars(select(RoomEvent).where(RoomEvent.room_id == room_id)
                                   .order_by(RoomEvent.at.desc()).limit(limit))

    async def session_starts(self, room_ids: list[str], start: datetime, end: datetime) -> list[RoomEvent]:
        return await self._scalars(select(RoomEvent).where(
            RoomEvent.room_id.in_(room_ids),
            RoomEvent.kind == "session",
            RoomEvent.title == "Teacher session started",
            RoomEvent.at >= start,
            RoomEvent.at < end,
        ))


class RoomStateChangeRepository(Repository[RoomStateChange]):
    model = RoomStateChange

    async def since(self, room_id: str, start: datetime, components: tuple[str, ...]) -> list[RoomStateChange]:
        """Transitions of a room since `start`, newest first."""
        return await self._scalars(
            select(RoomStateChange)
            .where(RoomStateChange.room_id == room_id, RoomStateChange.at >= start,
                   RoomStateChange.component.in_(components))
            .order_by(RoomStateChange.at.desc())
        )
