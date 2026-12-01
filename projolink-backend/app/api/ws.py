"""
WebSocket endpoints (cookie-authenticated).

/api/ws        live events: room.updated, room.deleted, alert.created, alert.updated,
               command.created, command.updated, broker.status, gateway.discovered,
               compatibility.updated
/api/ws/mqtt   raw MQTT stream for the Technical log. Client may send
               {"filter":"projolink/s12/#"} or {"paused":true}.
"""

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.core.config import settings
from app.core.deps import load_session
from app.db.session import SessionLocal
from app.mqtt.bridge import bridge
from app.realtime.hub import Client, hub, topic_matches

router = APIRouter()


async def _authenticate(ws: WebSocket):
    # Browsers send the session cookie on cross-site WebSocket requests too: only allow our frontend.
    origin = ws.headers.get("origin")
    if origin and origin not in settings.CORS_ORIGINS and origin != settings.FRONTEND_URL:
        return None
    async with SessionLocal() as db:
        sess = await load_session(db, ws.cookies.get(settings.SESSION_COOKIE_NAME))
        return sess.user if sess else None


@router.websocket("/ws")
async def live(ws: WebSocket):
    user = await _authenticate(ws)
    if user is None:
        await ws.close(code=4401)
        return
    await ws.accept()
    client = Client(ws=ws, user_id=user.id)
    hub.clients.add(client)
    await ws.send_json({"type": "broker.status", "data": {"online": bridge.connected}})
    try:
        while True:
            await ws.receive_text()  # keepalive pings from the client; nothing else expected
    except WebSocketDisconnect:
        pass
    finally:
        hub.clients.discard(client)


@router.websocket("/ws/mqtt")
async def mqtt_stream(ws: WebSocket):
    user = await _authenticate(ws)
    if user is None or not (user.permissions or {}).get("sendCommands"):
        await ws.close(code=4403)
        return
    await ws.accept()
    client = Client(ws=ws, user_id=user.id, topic_filter=ws.query_params.get("filter"))
    # Send the recent buffer first so the log is not empty on open.
    for msg in reversed(list(hub.mqtt_buffer)[:100]):
        if topic_matches(client.topic_filter, msg["topic"]):
            await ws.send_json({"type": "mqtt.message", "data": msg})
    hub.debug_clients.add(client)
    try:
        while True:
            data = await ws.receive_json()
            if "filter" in data:
                client.topic_filter = data["filter"] or None
            if "paused" in data:
                client.paused = bool(data["paused"])
    except WebSocketDisconnect:
        pass
    finally:
        hub.debug_clients.discard(client)
