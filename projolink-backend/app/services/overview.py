"""Overview page: the numbers at the top and the "fix first" list."""

from datetime import timedelta

from app.core.security import utcnow
from app.mqtt.bridge import bridge
from app.repositories import AlertRepository, IncidentRepository, RoomRepository
from app.schemas.common import Leds
from app.schemas.monitoring import FixFirstItem, OverviewOut
from app.services.base import Service


class OverviewService(Service):
    async def summary(self) -> OverviewOut:
        rooms = await RoomRepository(self.db).list_active()
        states = [(r, r.state) for r in rooms]
        faulted = [(r, s) for r, s in states if s and "fault" in (s.gateway_led, s.internet_led, s.projector_led)]
        faulted.sort(key=lambda rs: rs[1].fault_since or utcnow())
        resolved = await IncidentRepository(self.db).resolved_since(utcnow() - timedelta(days=7))
        avg = round(sum((i.resolved_at - i.started_at).total_seconds() for i in resolved) / 60 / len(resolved), 1) if resolved else None
        return OverviewOut(
            rooms_total=len(rooms),
            rooms_online=sum(1 for _, s in states if s and s.last_heartbeat_at and s.gateway_led == "ok"),
            rooms_awaiting_gateway=sum(1 for _, s in states if not s or s.last_heartbeat_at is None),
            rooms_with_faults=len(faulted),
            sessions_live=sum(1 for _, s in states if s and s.session_led == "active"),
            active_alerts=await AlertRepository(self.db).count_active(),
            avg_recovery_min=avg,
            fix_first=[FixFirstItem(room_id=r.id, room_name=r.name, building_name=r.building.name,
                                    leds=Leds(**s.leds()), fault_since=s.fault_since, headline=s.diagnosis_headline)
                       for r, s in faulted],
            broker_online=bridge.connected,
        )
