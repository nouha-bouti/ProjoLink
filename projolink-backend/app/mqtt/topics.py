"""
MQTT topic contract between gateways and the backend.

Gateway -> backend (room ids lower-case in topics, e.g. projolink/s12/status):
  {p}/{room}/heartbeat   {"ver":"2.4.1","uptime_h":312,"rssi":-51,"ch":36,"temp_c":44.2,"ip":"10.42.14.8","latency_ms":12}
  {p}/{room}/status      {"gw":"ok","inet":"ok|fault","proj":"ok|fault","sess":"active|idle","wifi":"ok|interference","since":"<iso>"}
  {p}/{room}/net         {"dns":"ok|timeout","latency_ms":18,"loss":0,"ssid":"Campus-Proj-S12"}
  {p}/{room}/projector   {"pjlink":"ok|timeout","power":"on","lamp_h":1284,"input":"HDMI1"}
  {p}/{room}/session     {"active":true,"clients":1,"bitrate_kbps":4820}
  {p}/{room}/availability  "online" | "offline"   (retained; "offline" is the gateway's MQTT Last Will)
  {p}/{room}/cmd/ack     {"id":123,"ok":true,"detail":"PJLink reply OK (14 ms)"}
  {p}/provision/announce {"mac":"a4:cf:12:9b:08:4e","ver":"2.4.1","ip":"10.42.99.20"}
  {p}/provision/{mac}/check/result  {"run_id":7,"results":{"uplink":{"status":"pass","detail":"16 ms"}, ...}}

Backend -> gateway:
  {p}/{room}/cmd                    {"id":123,"action":"retest_projector","issued_at":"<iso>","override":false}
  {p}/provision/{mac}/assign        {"room_id":"S18"}
  {p}/provision/{mac}/check         {"run_id":7,"checks":["uplink","port8883","projnet","pjlink"]}
  {p}/config                        {"heartbeat_timeout_sec":90,"internet_test_period_sec":60}  (retained)
"""

from app.core.config import settings

P = settings.MQTT_TOPIC_PREFIX
ROOM_KINDS = {"heartbeat", "status", "net", "projector", "session", "availability"}


def room_cmd(room_id: str) -> str:
    return f"{P}/{room_id.lower()}/cmd"


def provision_assign(mac: str) -> str:
    return f"{P}/provision/{mac.lower()}/assign"


def provision_check(mac: str) -> str:
    return f"{P}/provision/{mac.lower()}/check"


def config_topic() -> str:
    return f"{P}/config"
