from gateway.config import load_settings
from gateway.drivers.network_driver import NetworkDriver
from gateway.drivers.session_driver import SessionDriver, parse_proc_net_tcp
from gateway.drivers.wifi_driver import parse_iw_info, parse_iw_link, parse_proc_wireless, parse_station_dump

IW_INFO = """Interface wlan0
\tifindex 3
\taddr dc:a6:32:00:00:01
\tssid Campus-Proj-S12
\ttype AP
\twiphy 0
\tchannel 36 (5180 MHz), width: 80 MHz, center1: 5210 MHz
"""

STATION_DUMP = """Station 3c:22:fb:00:00:01 (on wlan0)
\tinactive time:\t120 ms
\ttx retries:\t40
\tsignal:  \t-48 [-48, -50] dBm
Station 3c:22:fb:00:00:02 (on wlan0)
\ttx retries:\t60
\tsignal:  \t-54 [-54, -56] dBm
"""

PROC_WIRELESS = """Inter-| sta-|   Quality        |   Discarded packets               | Missed | WE
 face | tus | link level noise |  nwid  crypt   frag  retry   misc | beacon | 22
 wlan0: 0000   70.  -40.  -256        0      0      0     17      2        0
"""

# 0x1C40 = 7232 (not a cast port), 0x1C44 = 7236 (Miracast), state 01 = ESTABLISHED, 0A = LISTEN
PROC_TCP = """  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 00000000:1C44 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 1 1
   1: 0132A8C0:1C44 0A32A8C0:D431 01 00000000:00000000 00:00000000 00000000     0        0 2 1
   2: 0132A8C0:1C44 0A32A8C0:D432 01 00000000:00000000 00:00000000 00000000     0        0 3 1
   3: 0132A8C0:1C40 0B32A8C0:D433 01 00000000:00000000 00:00000000 00000000     0        0 4 1
"""

ROUTE = """Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT
eth0\t00000000\t012A0A0A\t0003\t0\t0\t100\t00000000\t0\t0\t0
eth0\t002A0A0A\t00000000\t0001\t0\t0\t100\t00FFFFFF\t0\t0\t0
"""


def test_iw_parsers():
    assert parse_iw_info(IW_INFO) == {"ssid": "Campus-Proj-S12", "mode": "AP", "channel": 36}
    assert parse_station_dump(STATION_DUMP) == {"stations": 2, "rssi": -51, "retries": 100}
    assert parse_iw_link("Connected to aa:bb\n\tSSID: Campus\n\tsignal: -61 dBm\n") == {"ssid": "Campus", "rssi": -61}
    assert parse_proc_wireless(PROC_WIRELESS, "wlan0") == {"rssi": -40, "retries": 17}


def test_session_connections():
    # Two connections from the same laptop count as one client.
    assert parse_proc_net_tcp(PROC_TCP, {7236}) == {"0A32A8C0"}
    assert parse_proc_net_tcp(PROC_TCP, {7232}) == {"0B32A8C0"}
    assert parse_proc_net_tcp(PROC_TCP, {9999}) == set()


def test_session_driver_reads_proc(tmp_path):
    (tmp_path / "net").mkdir()
    (tmp_path / "net" / "tcp").write_text(PROC_TCP)
    r = SessionDriver([7236], proc_root=str(tmp_path), sys_root=str(tmp_path)).read()
    assert r.active and r.clients == 1


def test_default_gateway(tmp_path):
    (tmp_path / "net").mkdir()
    (tmp_path / "net" / "route").write_text(ROUTE)
    assert NetworkDriver(proc_root=str(tmp_path)).default_gateway() == "10.10.42.1"


def test_settings_from_env_file(tmp_path, monkeypatch):
    env = tmp_path / ".env"
    env.write_text("ROOM_ID=B04\nMQTT_PORT=8883\nMQTT_TLS=true\nCAST_PORTS=7236,7250,8009\n# comment\n")
    monkeypatch.delenv("ROOM_ID", raising=False)
    s = load_settings(env, STATE_DIR=str(tmp_path))
    assert (s.room, s.MQTT_PORT, s.MQTT_TLS, s.CAST_PORTS) == ("b04", 8883, True, [7236, 7250, 8009])
