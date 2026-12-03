# ProjoLink architecture

How the source code is organised, and which design patterns make it maintainable, modular and
scalable. Each pattern below answers a concrete problem of this project.

```mermaid
flowchart LR
    subgraph Room["Classroom (projolink-gateway, Raspberry Pi)"]
        D["Drivers<br/>LEDs · network · Wi-Fi · PJLink · session · system"]
        M["Managers<br/>health · lights · commands · event log"]
        S["MqttService"]
        D --> M --> S
    end
    S <-->|MQTT topics projolink/&lt;room&gt;/...| B[("Mosquitto broker")]
    B <--> BR
    subgraph API["projolink-backend (FastAPI)"]
        BR["mqtt/bridge.py<br/>Adapter"] --> IN["mqtt/inbound.py"] --> H["mqtt/handlers.py<br/>Strategy"]
        H --> SE["services/state_engine.py"]
        R["api/ routers"] --> SV["services/"]
        SE --> SV
        SV --> RP["repositories/<br/>Repository"] --> DB[("Supabase Postgres")]
        SV --> HUB["realtime/hub.py<br/>Observer"]
    end
    HUB -->|WebSocket /api/ws| FE
    FE["projolink_frontend (React)"] -->|REST /api| R
```

## 1. Three applications, one contract

| Part | Runs on | Talks to |
|---|---|---|
| `projolink-gateway/` | Raspberry Pi in each room | the broker (MQTT) |
| `projolink-backend/` | campus server | the broker, Postgres, the browsers |
| `projolink_frontend/` | the technician's browser | the backend (REST + WebSocket) |

They only depend on two contracts: the **MQTT topics** (`projolink-backend/app/mqtt/topics.py`) and
the **REST API** (`/api/docs`). Each part can be changed, tested and deployed alone.

## 2. Backend: layered architecture

```
app/
  api/            HTTP only: validate input, check the permission, call ONE service method
  services/       business rules (one Service class per area)
  repositories/   the only place with SQL queries
  domain/         pure logic: diagnosis rules, fault factory, LED vocabulary
  mqtt/           broker connection, message routing, one handler per message type
  realtime/       WebSocket hub (live updates to every open console)
  workers/        background jobs (watchdog, command time-outs, escalation)
  core/           config, security, permissions, business errors
  models/ schemas/  database tables / API shapes
```

A request always goes **router → service → repository**, never the other way. Example for
"I take this alert":

```mermaid
sequenceDiagram
    participant UI as React (AlertsView)
    participant R as api/monitoring.py
    participant S as AlertService
    participant Rep as AlertRepository
    participant H as hub (Observer)
    UI->>R: POST /api/alerts/1042/acknowledge
    R->>R: require("acknowledgeAlerts")
    R->>S: acknowledge(me, 1042)
    S->>Rep: by_id(1042)
    S->>S: rules: must be "active", assign, timeline, audit
    S->>H: broadcast("alert.updated")
    H-->>UI: every open console refreshes
```

## 3. Design patterns

| Pattern | Problem it solves in ProjoLink | Where |
|---|---|---|
| **Layered architecture** | HTTP, business rules and SQL were mixed in the same functions | `api/` → `services/` → `repositories/` |
| **Repository** | 44 SQL queries were spread over routers and services; changing a query meant hunting for it | `app/repositories/` (generic `Repository[T]` in `base.py`) |
| **Service layer** | The same rule (e.g. "a live session blocks a reboot") must give the same answer from the API, MQTT and background jobs | `app/services/*.py`, base class `services/base.py` |
| **Dependency injection** | Routers built their own objects; nothing could be swapped in tests | `Depends(provide(RoomService))` in `app/api/providers.py`; constructor injection in the gateway (`gateway/app.py`) |
| **Strategy + registry** | One long `if kind == "heartbeat" … elif "status" …` handled every MQTT message | `app/mqtt/handlers.py` (backend); `PJLinkCheck` / `TcpReachabilityCheck` in `gateway/drivers/projector_driver.py` |
| **Factory** | Incidents and alerts were assembled by hand in several places | `FaultFactory` in `app/domain/faults.py`; `LED_FACTORIES` in `gateway/drivers/led_driver.py` |
| **Chain of responsibility** | The plain-language diagnosis was a nested `if` | ordered `RULES` in `app/domain/diagnosis.py` |
| **Observer (publish/subscribe)** | Many parts react to one change: live consoles, e-mail, LEDs, the event log | backend `realtime/hub.py` + `services/notifications.py`; gateway `HealthManager.subscribe`; frontend `useLiveSocket` in `hooks/useProjoLinkData.ts` |
| **Command** | Remote actions must be sent, acknowledged or timed out, and audited | `Command` + `CommandTarget` rows, `services/commands.py`; gateway `CommandManager` / `CommandResult` |
| **Adapter** | The rest of the code should not depend on aiomqtt, gpiozero or the API JSON format | `mqtt/bridge.py`, `drivers/*` (gateway), `api/adapters.ts` (frontend) |
| **Facade** | Components should not build URLs or handle cookies | `projolink_frontend/src/api/projolink.ts` |
| **Singleton** | One broker connection and one WebSocket hub per process | `bridge = MqttBridge()`, `hub = Hub()`, `settings` |

### Example: adding a new gateway message type

Say gateways start sending `projolink/<room>/temperature`:

1. Add `"temperature"` to `ROOM_KINDS` in `app/mqtt/topics.py`.
2. Add one class in `app/mqtt/handlers.py`:
   ```python
   @register
   class TemperatureHandler(RoomMessageHandler):
       kind = "temperature"
       def apply(self, room, payload, now):
           room.state.last_payload = {**room.state.last_payload, "temp_c": payload.get("temp_c")}
           return {}  # no LED change
   ```
3. Nothing else changes: the bridge, the state engine and the API stay the same
   (**open/closed principle**).

### Example: adding a new fault type

Add one entry to `ALERT_TEMPLATES`, `FAULT_TYPE_BY_COMPONENT`, `FAULT_EVENT_TITLES` and
`RECOVERY_EVENT_TITLES` in `app/domain/faults.py`, plus a rule in `app/domain/diagnosis.py`.
The factory then builds the right incident and alert everywhere.

## 4. Gateway: drivers → managers → services

Already designed in layers by the gateway author (see `projolink-gateway/gateway/app.py`):

- **Drivers** touch hardware only (GPIO LEDs, PJLink socket, `ping`, `iw`, systemd).
- **Managers** hold the logic: `HealthManager` confirms a fault after N failed checks and
  notifies its subscribers (Observer); `LightManager` decides colours; `CommandManager`
  refuses a reboot during a presentation unless `override` is true.
- **Services**: `MqttService` speaks the topic contract with the backend.
- `GatewayApp` is the **composition root**: it builds every object and injects them.

## 5. Frontend

```
src/
  api/        client.ts (fetch + time-out) · projolink.ts (Facade) · adapters.ts (Adapter) · useLiveSocket.ts
  hooks/      useProjoLinkData.ts (store + live updates) · actions/* (one hook per domain) · useAppShell.ts
  components/ presentational views: they receive data and callbacks, they never call the API
  config/ i18n/  role presets, default settings, translations
  App.tsx     navigation + session + layout
```

## 6. Maintainability, modularity, scalability

**Maintainability**
- One responsibility per file. SQL lives only in `repositories/`, HTTP only in `api/`.
- Business errors (`core/errors.py`) are mapped to HTTP codes in one place.
- Tests:
  - gateway: 33 tests (`projolink-gateway/tests`)
  - backend: unit tests for the pure logic (`projolink-backend/tests`)
  - run both with `pytest`.

**Modularity**
- Each part is replaceable behind its interface: another broker library (the bridge),
  another database (repositories), another projector protocol (a `ProjectorCheck`
  strategy), another LED board (`LED_FACTORIES`).

**Scalability**
- The bridge gives **one queue per room**: rooms are processed in parallel, each room in
  order, and a burst from one room cannot block the others.
- Heartbeats that change nothing are written at most every 20 s per room.
- The REST API is stateless (sessions are in Postgres), so several API processes can run
  behind a load balancer.
- Current limit: the WebSocket hub and a few small caches live in process memory. To run
  several backend processes, move the hub to Redis pub/sub. Thanks to the Observer
  interface (`hub.broadcast`), only `realtime/hub.py` would change.

## 7. How the refactoring was checked

The refactoring did not change behaviour; it was verified, not assumed:
- **Backend (golden master):** the real FastAPI app ran a scenario before and after the
  change: 107 API calls, MQTT messages, background jobs, WebSocket events and e-mails.
  Both runs gave byte-identical results.
- **Frontend:** the old and new `App` were rendered in Chromium with the same backend
  answers. 12 screens gave identical HTML, with the same 52 API calls.
- **Gateway:** the existing 33 tests pass after the Strategy and Factory changes.
