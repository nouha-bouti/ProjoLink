"""
Command pattern: a remote action (re-test, reboot...) becomes a Command row with one target per
room. It is sent over MQTT, then each target is acknowledged by its gateway or times out, so
every command can be followed and audited from the Commands page.
"""

from __future__ import annotations

from datetime import timedelta

from app.core.config import settings
from app.core.deps import room_in_scope
from app.core.errors import Conflict, Forbidden, NotFound, Unprocessable
from app.core.security import utcnow
from app.models import Command, CommandTarget, RoomEvent, User
from app.mqtt import topics
from app.mqtt.bridge import bridge
from app.realtime.hub import hub
from app.repositories import CommandRepository, RoomEventRepository, RoomRepository
from app.schemas.monitoring import CommandOut
from app.services.audit import audit
from app.services.base import Service
from app.services.serializers import ACTION_LABELS, command_out

DESTRUCTIVE = {"restart_service", "reboot_gateway"}  # blocked while a presentation is live


class CommandService(Service):
    def __init__(self, db):
        super().__init__(db)
        self.commands = CommandRepository(db)
        self.rooms = RoomRepository(db)
        self.events = RoomEventRepository(db)

    async def _block(self, user: User, what: str, rooms: str, error: Exception):
        """Refused attempts are audited too (TP: every override/blocked action is traceable)."""
        audit(self.db, user, what, rooms, "Blocked")
        await self.db.commit()
        raise error

    async def dispatch(self, user: User, room_ids: list[str], action: str, override_reason: str | None) -> CommandOut:
        label = ACTION_LABELS[action]
        room_ids = sorted({r.upper() for r in room_ids})
        if not room_ids:
            raise Unprocessable("Select at least one room.")
        joined = ", ".join(room_ids)

        if not user.can("sendCommands"):
            await self._block(user, f"Blocked command · {label} (no sendCommands permission)", joined,
                              Forbidden(f"{user.role.base_role} accounts cannot publish commands to classroom gateways."))

        rooms = await self.rooms.by_ids(room_ids)
        found = {r.id for r in rooms}
        missing = [r for r in room_ids if r not in found]
        if missing:
            raise NotFound(f"Unknown room(s): {', '.join(missing)}")

        out_of_scope = [r.id for r in rooms if not room_in_scope(user, r.id, r.building_id)]
        if out_of_scope:
            await self._block(user, f"Blocked out-of-scope command · {label}", ", ".join(out_of_scope),
                              Forbidden(f"Room {', '.join(out_of_scope)} is outside your assigned room scope."))

        live = [r.id for r in rooms if r.state and r.state.session_led == "active"]
        use_override = False
        if action in DESTRUCTIVE and live:
            if not override_reason or not override_reason.strip():
                await self._block(user, f"Attempted {label} (session active)", ", ".join(live),
                                  Conflict(f"Presentation in progress in {', '.join(live)}. Give an override reason."))
            if not user.can("overrideBlockedCommands"):
                await self._block(user, f"Blocked override · {label}", ", ".join(live),
                                  Forbidden(f"{user.role.base_role} role cannot override live classroom session locks."))
            use_override = True

        now = utcnow()
        cmd = self.commands.add(Command(
            action=action,
            issued_by_user_id=user.id,
            issued_by_name=user.name,
            issued_at=now,
            override_used=use_override,
            override_reason=override_reason if use_override else None,
            targets=[CommandTarget(room_id=rid, status="sent", detail="Dispatched via MQTT") for rid in room_ids],
        ))
        for rid in room_ids:
            self.events.add(RoomEvent(room_id=rid, at=now, kind="command", title=f"{label} sent by {user.name}"))
        audit(self.db, user, f"Override live session lock · {label}" if use_override else label, joined, "Success",
              is_override=use_override, reason=override_reason if use_override else None)
        await self.db.flush()

        for target in cmd.targets:
            ok = await bridge.publish(topics.room_cmd(target.room_id),
                                      {"id": cmd.id, "action": action, "issued_at": now.isoformat(),
                                       # the gateway refuses restart/reboot during a session unless this is true
                                       "override": use_override})
            if not ok:
                target.status = "failed"
                target.detail = "Broker offline: command not delivered"
        await self.db.commit()

        out = command_out(cmd)
        await hub.broadcast("command.created", out)
        return out

    async def list(self, room: str | None, limit: int) -> list[CommandOut]:
        out = [command_out(c) for c in await self.commands.recent(min(limit, 500))]
        if room:
            out = [c for c in out if room.upper() in c.rooms]
        return out

    # ---- answers from the gateways ------------------------------------------------------
    async def acknowledge(self, room_id: str, payload: dict) -> None:
        """projolink/<room>/cmd/ack from a gateway."""
        target = await self.commands.target(int(payload.get("id", 0)), room_id)
        if target is None or target.status != "sent":
            return
        target.status = "confirmed" if payload.get("ok", True) else "failed"
        target.detail = payload.get("detail")
        target.acked_at = utcnow()
        await self.db.commit()
        await hub.broadcast("command.updated", {"commandId": target.command_id, "roomId": room_id,
                                                 "status": target.status, "detail": target.detail})

    async def fail_unanswered(self) -> None:
        """Background job: a target without an ack after COMMAND_ACK_TIMEOUT_SEC is failed."""
        cutoff = utcnow() - timedelta(seconds=settings.COMMAND_ACK_TIMEOUT_SEC)
        rows = await self.commands.unanswered_targets(cutoff)
        for t in rows:
            t.status = "failed"
            t.detail = f"No acknowledgement within {settings.COMMAND_ACK_TIMEOUT_SEC} s"
        if rows:
            await self.db.commit()
            for t in rows:
                await hub.broadcast("command.updated", {"commandId": t.command_id, "roomId": t.room_id,
                                                         "status": t.status, "detail": t.detail})
