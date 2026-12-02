"""
Routes every message received from the broker to the code that handles it.

    projolink/<room>/<kind>              → state engine (one handler per kind, see handlers.py)
    projolink/<room>/availability=offline → gateway LED red (MQTT last will)
    projolink/<room>/cmd/ack             → CommandService.acknowledge
    projolink/provision/announce         → ProvisioningService.on_announce
    projolink/provision/<mac>/check/result → ProvisioningService.on_check_result

The bridge (bridge.py) only does the network part; it never touches the database.
"""

from app.db.session import SessionLocal
from app.services import state_engine
from app.services.commands import CommandService
from app.services.provisioning import ProvisioningService


async def room_message(room_id: str, kind: str, payload) -> None:
    async with SessionLocal() as db:
        if kind == "availability":
            room = await state_engine.get_room_with_state(db, room_id)
            if room:
                await state_engine.mark_gateway_offline(db, room, source="mqtt")
        else:
            await state_engine.handle_room_message(db, room_id, kind, payload)


async def other_message(parts: list[str], payload) -> None:
    room_id, kind = parts[1].upper(), parts[2]
    async with SessionLocal() as db:
        if parts[1] == "provision":
            if parts[2] == "announce" and isinstance(payload, dict):
                await ProvisioningService(db).on_announce(payload)
            elif len(parts) == 5 and parts[3] == "check" and parts[4] == "result" and isinstance(payload, dict):
                await ProvisioningService(db).on_check_result(payload)
        elif kind == "cmd" and len(parts) == 4 and parts[3] == "ack" and isinstance(payload, dict):
            await CommandService(db).acknowledge(room_id, payload)
