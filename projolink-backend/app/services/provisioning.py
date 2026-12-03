"""Install wizard + compatibility check: discovering, testing and claiming new gateways."""

from __future__ import annotations

from datetime import timedelta

from app.core.config import settings
from app.core.errors import NotFound, Unprocessable
from app.core.security import utcnow
from app.models import CompatibilityRun, Gateway, User
from app.mqtt import topics
from app.mqtt.bridge import bridge
from app.realtime.hub import hub
from app.repositories import CompatibilityRunRepository, GatewayRepository
from app.services.audit import audit
from app.services.base import Service
from app.services.rooms import RoomService

COMPAT_FIX_HINTS = {
    "uplink": "Verify the VLAN patch cable on the floor distribution switch.",
    "port8883": "Ask IT to open outbound TCP port 8883 from the Classroom VLAN.",
    "projnet": "Assign a static IP or enable Wi-Fi client mode in the projector menu.",
    "pjlink": "Enable PJLink Class 1 in projector network settings.",
}


class ProvisioningService(Service):
    def __init__(self, db):
        super().__init__(db)
        self.gateways = GatewayRepository(db)
        self.runs = CompatibilityRunRepository(db)

    async def list_gateways(self, status: str | None) -> list[Gateway]:
        return await self.gateways.list(status)

    async def claim(self, me: User, mac: str, room_id: str) -> Gateway:
        gw = await self.gateways.by_mac(mac.lower())
        if gw is None:
            raise NotFound("Gateway not discovered yet. Power it on and wait for the announce message.")
        room = await RoomService(self.db).get(room_id)
        previous = await self.gateways.for_room(room.id)
        if previous and previous.id != gw.id:
            previous.room_id, previous.status = None, "retired"
            await self.db.flush()
        gw.room_id, gw.status, gw.claimed_at = room.id, "claimed", utcnow()
        audit(self.db, me, f"Claimed gateway {gw.mac} for room {room.id}", room.id)
        await self.db.commit()
        await bridge.publish(topics.provision_assign(gw.mac), {"room_id": room.id}, retain=True)
        return gw

    async def start_run(self, me: User, target_label: str, gateway_mac: str | None, room_id: str | None,
                        checks: list[str], simulate_fail: list[str]) -> CompatibilityRun:
        mac = gateway_mac
        if not mac and room_id:
            room = await RoomService(self.db).get(room_id)
            mac = room.gateway.mac if room.gateway else None
        if not mac:
            raise Unprocessable("Give gateway_mac, or a room_id whose gateway is claimed.")
        run = self.runs.add(CompatibilityRun(target_label=target_label, gateway_mac=mac.lower(), room_id=room_id,
                                             requested_by_user_id=me.id, checks=list(checks), status="running",
                                             results={}, started_at=utcnow()))
        audit(self.db, me, f"Started compatibility check for {target_label}", room_id or "—")
        await self.db.flush()
        ok = await bridge.publish(topics.provision_check(mac), {"run_id": run.id, "checks": run.checks,
                                                               "simulate_fail": simulate_fail})
        if not ok:
            run.status, run.finished_at = "fail", utcnow()
            run.results = {"broker": {"status": "fail", "detail": "Broker offline"}}
        await self.db.commit()
        return run

    async def get_run(self, run_id: int) -> CompatibilityRun:
        run = await self.runs.get(run_id)
        if run is None:
            raise NotFound("Run not found.")
        for check, res in (run.results or {}).items():
            if isinstance(res, dict) and res.get("status") == "fail":
                res.setdefault("fixHint", COMPAT_FIX_HINTS.get(check))
        return run

    # ---- messages from gateways -------------------------------------------------------------
    async def on_announce(self, payload: dict) -> None:
        """Unclaimed gateway announcing itself (install wizard, step 1)."""
        mac = str(payload.get("mac", "")).lower()
        if not mac:
            return
        gw = await self.gateways.by_mac(mac)
        now = utcnow()
        if gw is None:
            gw = self.gateways.add(Gateway(mac=mac, status="discovered", first_seen_at=now))
        gw.last_seen_at = now
        gw.firmware_version = payload.get("ver", gw.firmware_version)
        gw.ip = payload.get("ip", gw.ip)
        await self.db.commit()
        if gw.status == "discovered":
            await hub.broadcast("gateway.discovered", {"mac": gw.mac, "ip": gw.ip, "firmwareVersion": gw.firmware_version})

    async def on_check_result(self, payload: dict) -> None:
        run = await self.runs.get(int(payload.get("run_id", 0)))
        if run is None or run.status != "running":
            return
        results = {**(run.results or {}), **(payload.get("results") or {})}
        run.results = results
        if all(c in results for c in run.checks):
            run.status = "fail" if any(results[c].get("status") == "fail" for c in run.checks) else "pass"
            run.finished_at = utcnow()
        await self.db.commit()
        await hub.broadcast("compatibility.updated", {"id": run.id, "status": run.status, "results": run.results})

    async def time_out_runs(self) -> None:
        """Background job: runs without an answer after COMPAT_RUN_TIMEOUT_SEC."""
        run_cutoff = utcnow() - timedelta(seconds=settings.COMPAT_RUN_TIMEOUT_SEC)
        runs = await self.runs.running_since_before(run_cutoff)
        for run in runs:
            run.status = "timeout"
            run.finished_at = utcnow()
        if runs:
            await self.db.commit()
