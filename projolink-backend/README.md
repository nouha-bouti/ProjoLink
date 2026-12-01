# ProjoLink backend (FastAPI + Supabase Postgres + MQTT)

Backend for the ProjoLink supervision console. It ingests gateway telemetry over MQTT,
detects faults, opens incidents and alerts, dispatches remote commands, and serves the
React console over REST + WebSocket.

## 1. Requirements

- Python 3.11+
- Docker (for the local MQTT broker and the test mail inbox)
- A Supabase project

## 2. Create the database tables in Supabase

1. Supabase Dashboard → **SQL Editor** → **New query**
2. Paste all of `sql/001_schema.sql` → **Run**
3. You should see 22 tables under the `projolink` schema (Table Editor → schema dropdown).

The tables live in a private `projolink` schema with RLS enabled and no grants for
`anon` / `authenticated`, so Supabase's public Data API cannot read them. Only this
backend (connecting as `postgres`) can.

## 3. Install and configure

```bash
cd projolink-backend
python -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                 # Windows: copy .env.example .env
```

Edit `.env` → `DATABASE_URL`:
Supabase Dashboard → **Connect** → **Session pooler** → copy the URI, then change
`postgresql://` to `postgresql+asyncpg://` and put in your database password
(URL-encode special characters, e.g. `@` → `%40`).

## 4. Start the broker + mail inbox, seed, run

```bash
docker compose up -d                 # Mosquitto :1883, Mailpit inbox http://localhost:8025
python -m scripts.seed --reset       # loads the frontend mock data (40 rooms, 12 accounts...)
python run.py                        # API on http://localhost:8000, docs at /api/docs
```

In a second terminal, start the fake gateways, then set `WATCHDOG_ENABLED=true` in `.env`
and restart the API:

```bash
python -m scripts.gateway_simulator            # S12 projector + B04 Internet faults, like the mock
python -m scripts.gateway_simulator --chaos    # random faults over time
```

Sign in with `karim.benali@univ-constantine2.dz` / `ProjoLink-2026!` (all active seed accounts
use this password). E-mails (alerts, invites, resets) appear in Mailpit.

## 5. Project structure

```
projolink-backend/
├── sql/001_schema.sql          # run once in Supabase
├── app/
│   ├── main.py                 # FastAPI app; lifespan starts MQTT bridge + background jobs
│   ├── core/                   # config (.env), security (argon2, tokens), deps (auth, RBAC), permissions
│   ├── db/session.py           # async SQLAlchemy engine (asyncpg, SSL, Supabase pooler aware)
│   ├── models/                 # SQLAlchemy models = the 22 tables
│   ├── schemas/                # Pydantic API models (camelCase JSON, matches the React types)
│   ├── services/               # business logic: state engine, commands, users, stats, audit, e-mail
│   ├── api/                    # routers: auth, users+roles, rooms, monitoring, system, ws
│   ├── mqtt/                   # topic contract + the single MQTT connection
│   ├── realtime/hub.py         # WebSocket fan-out + MQTT debug ring buffer
│   └── workers/jobs.py         # heartbeat watchdog, command timeouts, alert escalation
├── scripts/seed.py             # mock data → database
├── scripts/gateway_simulator.py
├── docker-compose.yml          # mosquitto + mailpit
└── run.py
```

## 6. Tables

| Area | Table | Purpose |
|---|---|---|
| Accounts | `roles` | Admin / Technician / Read-only + custom roles, permissions JSON |
| | `users` | accounts, per-user permissions, status, password hash, lockout |
| | `user_scope_buildings`, `user_scope_rooms` | room scope when `all_rooms = false` |
| | `user_sessions` | cookie sessions (idle 30 min, force sign-out) |
| | `user_tokens` | 48 h invitations + password resets (hashed) |
| | `access_requests` | "Request access" from Read-only users |
| Rooms | `buildings`, `rooms` | campus layout, floor-plan boxes, teacher QR token |
| | `gateways` | MAC, firmware, claimed room (install wizard) |
| | `room_state` | current 4 LEDs + live metrics, one row per room |
| | `room_state_changes` | LED transitions only (feeds 24 h timeline + stats) |
| | `room_events` | "Recent events" on room detail |
| Faults | `incidents`, `incident_timeline` | History tab |
| | `alerts` | Alerts tab + notifications |
| | `teacher_reports` | "Report a problem" from the QR page |
| Commands | `commands`, `command_targets` | one status per room |
| System | `audit_log` | every action, including blocked ones |
| | `system_settings` | single row: detection, notifications, broker, theme |
| | `compatibility_runs` | compatibility check + wizard network/projector tests |

## 7. API summary (all under `/api`)

| Screen | Endpoints |
|---|---|
| Login / session | `POST /auth/login` · `POST /auth/logout` · `GET /auth/me` · `PATCH /auth/me/preferences` · `POST /auth/change-password` · `POST /auth/forgot-password` · `POST /auth/reset-password` |
| Invitation | `GET /auth/invitations/{token}` · `POST /auth/invitations/{token}/accept` · `POST /auth/invitations/{token}/request-new` |
| Overview | `GET /overview` |
| Rooms | `GET /buildings` · `GET /rooms?building=&floor=` · `GET /rooms/{id}` · `/events` · `/timeline` · `POST /rooms/{id}/diagnostics` · `POST /rooms/{id}/resolve` |
| Alerts | `GET /alerts?status=active,acknowledged` · `POST /alerts/{id}/acknowledge` · `POST /alerts/{id}/resolve` · `PATCH /alerts/{id}` |
| History | `GET /incidents?room=&faultType=&period=today\|7d&duration=short\|long` · `GET /incidents/export.csv` · `GET /incidents/{id}` |
| Commands | `POST /commands` · `GET /commands` |
| Statistics | `GET /stats?range=7d\|30d\|semester&building=` · `GET /stats/export.csv` |
| Manage → Rooms | `POST /rooms` · `PATCH /rooms/{id}` · `DELETE /rooms/{id}` · `POST /buildings` · `GET /rooms/{id}/teacher-link` |
| Install wizard | `GET /provisioning/gateways` · `POST /provisioning/claim` |
| Compatibility | `POST /compatibility-runs` · `GET /compatibility-runs/{id}` |
| Accounts | `GET/POST /users` · `PATCH/DELETE /users/{id}` · `/disable` · `/enable` · `/reset-password` · `/force-sign-out` · `/resend-invite` · `DELETE /users/{id}/invite` · `POST /users/invites/resend-expired` · `GET /users/{id}/activity` · `POST /access-requests` |
| Roles | `GET/POST /roles` · `PATCH/DELETE /roles/{id}` · `GET /roles/presets` |
| Settings | `GET/PATCH /settings` · `POST /settings/test-smtp` · `POST /settings/test-broker` |
| Audit | `GET /audit?who=&overridesOnly=true` |
| Teacher QR (public) | `GET /public/rooms/{token}` · `POST /public/rooms/{token}/report` |
| Live | `WS /ws` (events) · `WS /ws/mqtt?filter=projolink/s12/%23` (Technical log) |
| Health | `GET /health` (drives the "Live data paused" banner) |

Every request needs the session cookie except login, forgot/reset password, invitations,
`/public/*` and `/health`.

## 8. Connect the React frontend

`vite.config.ts`: proxy the API so the session cookie stays same-origin:

```ts
server: {
  proxy: {
    '/api': { target: 'http://localhost:8000', changeOrigin: true, ws: true },
  },
},
```

Call it with `credentials: 'include'`:

```ts
const api = (path: string, init?: RequestInit) =>
  fetch(`/api${path}`, { credentials: 'include', headers: { 'Content-Type': 'application/json' }, ...init })
    .then(async (r) => (r.ok ? r.json() : Promise.reject(await r.json())));

const ws = new WebSocket(`${location.origin.replace('http', 'ws')}/api/ws`);
ws.onmessage = (e) => { const { type, data } = JSON.parse(e.data); /* room.updated, alert.created ... */ };
```

Type changes in `types.ts`: ids for alerts/incidents/commands/users become numbers (a
`code` like `ALT-1042` is included for display); times are ISO strings (format them in the
UI); `internetTest` is `{ ok, latencyMs, error }`; `isCurrentUser` comes from the API.

## 9. Notes

- **One process.** The MQTT bridge and jobs run inside the API. Don't start several
  uvicorn workers; move the bridge to its own process first (otherwise alerts duplicate).
- **Production MQTT:** TLS on 8883, a username/password or client certificate per gateway,
  and an ACL per room. Set `MQTT_TLS=true` and `MQTT_CA_FILE`.
- **Production cookies:** serve over HTTPS and set `COOKIE_SECURE=true`.
- **Schema changes later:** add Alembic and make `sql/001_schema.sql` the baseline.
- Broker host/port in the Settings screen are used by "Test connection"; the live bridge
  reads `MQTT_HOST`/`MQTT_PORT` from `.env` (restart to change).
