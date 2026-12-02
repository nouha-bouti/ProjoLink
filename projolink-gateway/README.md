# ProjoLink gateway (Raspberry Pi 4)

The software that runs **inside each classroom box**. It replaces
`projolink-backend/scripts/gateway_simulator.py` on real hardware: it reads the state of
the room, lights the 8 LEDs of the TP3b HAT and speaks the same MQTT contract as the
backend (`projolink-backend/app/mqtt/topics.py`).

## 1. Architecture (Services → Managers → Drivers)

Same layering as the course diagram *"Architecture génie-logicielle"*:

```
                     ┌──────────────────────── projolink-gateway ────────────────────────┐
  Backend +          │  Services          Managers                Drivers                 │      Hardware
  console   ◄─MQTT─► │ ┌────────────┐   ┌────────────────┐    ┌──────────────────┐        │
  (Mosquitto)        │ │            │──►│ Light Manager  │───►│ LED Driver       │──GPIO──┼──► 8 LEDs (actuators)
                     │ │ MQTT /     │   └────────────────┘    └──────────────────┘        │
                     │ │ IoT        │   ┌────────────────┐    ┌──────────────────┐        │
                     │ │ service    │──►│ Health Manager │───►│ Network Driver   │──eth0──┼──► campus uplink
                     │ │            │   │                │───►│ Wi-Fi Driver     │──wlan0─┼──► classroom Wi-Fi
                     │ │            │   │                │───►│ Projector Driver │──4352──┼──► projector (PJLink)
                     │ │            │   │                │───►│ Session Driver   │─/proc──┼──► teacher laptops
                     │ │            │   └────────────────┘    │ System Driver    │─/sys───┼──► SoC temp, services
                     │ │            │   ┌────────────────┐    └──────────────────┘        │      (sensors)
                     │ │            │──►│ Command Manager│──► Projector / System drivers  │
                     │ └────────────┘   │ Event Log      │                                │
                     │                  └────────────────┘                                │
                     └────────────────────────────────────────────────────────────────────┘
```

| Course diagram | ProjoLink |
|---|---|
| Services Web/IoT | `services/mqtt_service.py`: heartbeat, status, commands, provisioning, Last Will |
| Light Manager | `managers/light_manager.py`: state → LED colour (green steady / red blinking) |
| Temperature Manager (sensor manager) | `managers/health_manager.py`: reads every sensor driver, confirms faults, builds payloads |
| *(extra)* | `managers/command_manager.py`: remote commands with the "never cut a presentation" rule |
| Diode Driver | `drivers/led_driver.py`: the 8 LEDs on GPIO |
| Relay Driver (actuator) | `drivers/projector_driver.py` power on/off and `drivers/system_driver.py` restart/reboot |
| DH11 / DS18B20 Drivers (sensors) | `drivers/network_driver.py`, `wifi_driver.py`, `projector_driver.py`, `session_driver.py`, `system_driver.py` (SoC temperature) |
| GPIO | BCM pins of the TP3b HAT (table below) |

ProjoLink has no relay or temperature probe on its board: its "sensors" are the network,
the projector and the presentation session (TP1, perception layer). Each one still gets its
own driver, so a new sensor only needs a new driver + one line in the Health manager.

## 2. LEDs (TP3b wiring)

| Function | Green (normal) | Red (fault) | Green on | Red blinking | Both off |
|---|---|---|---|---|---|
| Gateway | LED1 GPIO17 · pin 11 | LED2 GPIO27 · pin 13 | connected to the broker | broker unreachable | – |
| Internet | LED3 GPIO22 · pin 15 | LED4 GPIO5 · pin 29 | DNS + uplink OK | Internet check failed twice | not tested yet |
| Projector | LED5 GPIO6 · pin 31 | LED6 GPIO13 · pin 33 | PJLink answers | no PJLink reply twice | not tested yet |
| Session | LED7 GPIO19 · pin 35 | LED8 GPIO26 · pin 37 | a teacher is presenting | receiver service down | idle |

- Gateway green **slow blink** = connected but not yet assigned to a room (install wizard).
- At boot every LED lights once (green row, then red row): a dead LED is visible at a glance.
- One colour per function at a time → at most 4 LEDs lit (~26 mA, inside the TP3b budget).

## 3. Try it on a laptop (no Raspberry Pi)

```bash
cd projolink-gateway
python3 -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env                                    # set MQTT_HOST=localhost
python -m pytest                                        # 33 tests, no broker needed
```

With the backend running (`docker compose up -d` + `python run.py`, see the main README):

```bash
python tools/fake_projector.py &                        # a fake PJLink projector on 127.0.0.1:4352
PROJECTOR_HOST=127.0.0.1 python -m gateway --mock --room S12
```

Room S12 in the console is now fed by this process instead of the simulator (stop the
simulator, or it will overwrite S12). Stop `fake_projector.py` and the projector LED of S12
turns red after two checks; start it again and the fault closes by itself.

Other commands:

```bash
python -m gateway --check          # read every sensor once and print the JSON payloads
python -m gateway --led-test       # on the Pi: sweep the 8 LEDs, then show each state
python -m gateway --events         # last 30 events stored on the box
```

## 4. Install on the Raspberry Pi 4

```bash
sudo apt install -y python3-venv python3-gpiozero python3-lgpio iw
sudo useradd -r -G gpio projolink
sudo mkdir -p /opt/projolink-gateway && sudo cp -r . /opt/projolink-gateway
cd /opt/projolink-gateway
sudo python3 -m venv --system-site-packages .venv      # reuse apt's gpiozero/lgpio
sudo .venv/bin/pip install aiomqtt
sudo cp .env.example .env && sudo nano .env            # MQTT_HOST, PROJECTOR_HOST...
sudo chown -R projolink:gpio /opt/projolink-gateway

sudo -u projolink .venv/bin/python -m gateway --led-test    # check the wiring first
sudo -u projolink .venv/bin/python -m gateway --check       # check the sensors

sudo visudo -f /etc/sudoers.d/projolink-gateway             # paste systemd/projolink-gateway.sudoers
sudo cp systemd/projolink-gateway.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now projolink-gateway
journalctl -u projolink-gateway -f
```

Leave `ROOM_ID` empty: the box announces its MAC on `projolink/provision/announce`, shows up
in **Manage → Rooms → install wizard**, runs the compatibility checks, and saves the room the
technician picks in `var/room_id`.

## 5. Reliability rules (TP1, objective 4)

| Rule | Where |
|---|---|
| Heartbeat every `HEARTBEAT_SEC` (at most a third of the backend timeout) | `MqttService._periodic`, `_apply_config` |
| Gateway death detected by the broker (`availability` = `offline`, MQTT Last Will) | `MqttService.run` |
| Automatic reconnection, back-off 2 → 30 s, full state re-sent on reconnect | `MqttService.run`, `publish_full_state` |
| A fault needs `FAULT_CONFIRM_COUNT` failed checks; recovery is immediate | `managers/health_manager.py` |
| Real fault start time (`since`) sent to the backend, even after an outage | `HealthManager.status_payload` |
| Local event memory on the SD card | `managers/event_log.py` → `var/events.jsonl` |
| Restart/reboot refused during a presentation unless `"override": true` | `CommandManager.execute` |
| Watchdog reboot after `WATCHDOG_REBOOT_AFTER_MIN` without broker, postponed while presenting | `GatewayApp.watchdog` |

## 6. MQTT messages sent by the gateway

```
projolink/s12/availability  "online"                      retained (Last Will: "offline")
projolink/s12/heartbeat     {"ver":"2.5.0","uptime_h":312,"temp_c":44.2,"ip":"10.42.14.8","rssi":-51,"ch":36,"latency_ms":18}
projolink/s12/status        {"gw":"ok","inet":"ok","proj":"fault","sess":"active","wifi":"ok","since":"2026-12-02T08:14:03+00:00"}   retained
projolink/s12/net           {"dns":"ok","loss":0,"latency_ms":18,"ssid":"Campus-Proj-S12"}
projolink/s12/projector     {"pjlink":"ok","latency_ms":12,"power":"on","input":"HDMI1","lamp_h":1284}
projolink/s12/session       {"active":true,"clients":1,"bitrate_kbps":4820}
projolink/s12/cmd/ack       {"id":42,"ok":true,"detail":"PJLink reply OK (12 ms)"}
```

## 7. Files

```
projolink-gateway/
├── gateway/
│   ├── __main__.py           # CLI: run, --mock, --check, --led-test, --events
│   ├── app.py                # wires drivers → managers → services
│   ├── config.py             # .env settings
│   ├── drivers/              # led, network, wifi, projector (PJLink), session, system
│   ├── managers/             # light, health, command, event_log
│   └── services/             # mqtt_service
├── tools/fake_projector.py   # PJLink projector for tests and demos
├── tests/                    # pytest, no broker or Pi needed
└── systemd/                  # service unit + sudoers rule
```
