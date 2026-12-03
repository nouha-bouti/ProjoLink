"""Public teacher page (QR code in each room): no login, rate-limited problem reports."""

import hashlib
import time

from app.core.errors import NotFound, TooManyRequests
from app.core.security import utcnow
from app.domain.faults import FaultFactory
from app.domain.leds import HEALTHY_LEDS
from app.models import Room, TeacherReport
from app.realtime.hub import hub
from app.repositories import AlertRepository, RoomRepository, TeacherReportRepository
from app.schemas.common import Leds, Message
from app.schemas.monitoring import TeacherRoomOut
from app.services.audit import audit
from app.services.base import Service
from app.services.notifications import notify_alerts
from app.services.serializers import alert_out

_last_report: dict[str, float] = {}
REPORT_COOLDOWN_SEC = 120


class TeacherPageService(Service):
    async def room(self, token: str) -> Room:
        room = await RoomRepository(self.db).by_public_token(token)
        if room is None or not room.is_active:
            raise NotFound("Unknown room link.")
        return room

    async def status(self, token: str) -> TeacherRoomOut:
        room = await self.room(token)
        leds = room.state.leds() if room.state else dict(HEALTHY_LEDS)
        if "fault" in (leds["gateway"], leds["projector"]):
            text_ = "The projector link has a problem. IT has been notified."
        elif leds["internet"] == "fault":
            text_ = "Local projection works, but campus Internet is down."
        else:
            text_ = "Everything is ready. Connect to the Wi-Fi below to start presenting."
        return TeacherRoomOut(room_id=room.id, room_name=room.name, building_name=room.building.name,
                              wifi_ssid=room.wifi_ssid, leds=Leds(**leds), status_text=text_)

    async def report(self, token: str, message: str | None, ip: str) -> Message:
        room = await self.room(token)
        key = f"{ip}:{room.id}"
        now = time.monotonic()
        if now - _last_report.get(key, 0) < REPORT_COOLDOWN_SEC:
            raise TooManyRequests("Thanks, your report was already received. IT is on it.")
        _last_report[key] = now

        leds = room.state.leds() if room.state else dict(HEALTHY_LEDS)
        alert = AlertRepository(self.db).add(FaultFactory.teacher_report_alert(room.id, message, leds, utcnow()))
        await self.db.flush()
        TeacherReportRepository(self.db).add(TeacherReport(room_id=room.id, alert_id=alert.id, message=message,
                                                           ip_hash=hashlib.sha256(ip.encode()).hexdigest()[:16]))
        audit(self.db, None, f"Teacher problem report (ALT-{alert.id})", room.id, actor_name="Teacher (QR page)")
        await self.db.commit()
        await notify_alerts(self.db, room, [alert])
        await hub.broadcast("alert.created", alert_out(alert))
        return Message(detail="Thanks! IT has been notified and will come to your room.")
