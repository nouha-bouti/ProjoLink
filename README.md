# ProjoLink

Supervision console for campus classroom projectors. A small gateway in each room reports four
lights (**Gateway · Internet · Projector · Session**) over MQTT. The backend detects faults, opens
incidents and alerts, and sends remote commands. The React console shows everything live.

```
ProjoLink/
├── projolink_frontend/    React 19 + Vite + Tailwind  → http://localhost:3000
├── projolink-backend/     FastAPI + Supabase Postgres + MQTT → http://localhost:8000
└── projolink-gateway/     Raspberry Pi 4 software: drivers (LEDs, PJLink, network) → managers → MQTT service
```

With no real Raspberry Pi gateways yet, a **simulator** plays the 40 classroom boxes.

How the code is organised (layers and design patterns): see **[ARCHITECTURE.md](ARCHITECTURE.md)**.
The real box runs `projolink-gateway/` (see [its README](projolink-gateway/README.md)); on a
laptop it also runs with `python -m gateway --mock --room S12` next to the simulator.

---

## 1. Install these first

| Tool | Version | Check with |
|---|---|---|
| [Git](https://git-scm.com/downloads) | any | `git --version` |
| [Python](https://www.python.org/downloads/) | **3.11 or newer** | `python3 --version` (Windows: `python --version`) |
| [Node.js](https://nodejs.org/) | **22 LTS** (Vite 8 needs 20.19+) | `node --version` |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | any, and **it must be running** | `docker --version` |

> **Mac with Anaconda:** if your terminal shows `(base)`, run `conda deactivate` before creating
> the Python environment, otherwise the wrong Python is used.

---

## 2. Get the code

```bash
git clone https://github.com/nouha-bouti/ProjoLink.git
cd ProjoLink
```

> Keep the project **outside** `Downloads`, `Desktop` and `Documents` on macOS (for example in
> `~/Projects/ProjoLink`). Docker is often not allowed to read those folders.

---

## 3. The database (Supabase)

The data lives in a Supabase Postgres database, not on your computer. Choose **one** option:

### Option A: use the team database (simplest)

Ask **Nouha** for the `DATABASE_URL` line, sent privately (WhatsApp, e-mail…).
It contains the database password, so it is **never** in GitHub.
The tables and test data already exist: skip to step 4.

> ⚠️ On the shared database, **never run `python -m scripts.seed --reset`**. It erases
> everything for the whole team.

### Option B: your own Supabase project

1. Create a free project on [supabase.com](https://supabase.com) and note the database password.
2. **SQL Editor → New query** → paste all of `projolink-backend/sql/001_schema.sql` → **Run**.
3. New query → paste `projolink-backend/sql/002_before_after.sql` → **Run**.
4. **Connect** (top bar) → **Session pooler** → copy the URI. You will use it in step 4.
5. After step 4, fill the tables with test data: `python -m scripts.seed --reset`.

---

## 4. Backend setup (once)

```bash
cd projolink-backend
```

**macOS / Linux**
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

**Windows (PowerShell)**
```powershell
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
```

Your prompt now starts with `(.venv)`. Open the new **`.env`** file and set `DATABASE_URL`:

```
DATABASE_URL=postgresql+asyncpg://postgres.abcdefghijkl:YOUR_PASSWORD@aws-0-eu-central-1.pooler.supabase.com:5432/postgres
```

- It must start with `postgresql+asyncpg://` (not just `postgresql://`).
- Use the **Session pooler** address, port **5432**.
- Special characters in the password must be encoded: `@` → `%40`, `#` → `%23`, `/` → `%2F`.

Leave the other lines as they are.

> `.env` is ignored by Git (see `.gitignore`). **Never commit it.** Only `.env.example` is shared.

---

## 5. Frontend setup (once)

In a **new terminal**:

```bash
cd ProjoLink/projolink_frontend
npm install
```

The frontend needs no `.env`. It sends every `/api` call to the backend on port 8000 (see
`vite.config.ts`).

---

## 6. Run the project (every time)

You need **Docker Desktop open** and **3 terminals**.

**Terminal 1: broker + backend**
```bash
cd projolink-backend
source .venv/bin/activate          # Windows: .venv\Scripts\activate
docker compose up -d               # MQTT broker (1883) + test mail inbox (8025)
python run.py                      # API → http://localhost:8000/api/docs
```

**Terminal 2: fake gateways**
```bash
cd projolink-backend
source .venv/bin/activate          # Windows: .venv\Scripts\activate
python -m scripts.gateway_simulator --heal-on-retest
```

**Terminal 3: frontend**
```bash
cd projolink_frontend
npm run dev
```

Open **http://localhost:3000**.

### Test accounts

All active test accounts use the password **`ProjoLink-2026!`**

| E-mail | Role |
|---|---|
| `karim.benali@univ-constantine2.dz` | Admin |
| `rania.zebiri@univ-constantine2.dz` | Admin |
| `nadia.mansouri@univ-constantine2.dz` | Technician (all rooms) |
| `sofiane.larbi@univ-constantine2.dz` | Technician (building S only) |
| `samira.khelifi@univ-constantine2.dz` | Read-only |

> One browser = one signed-in account. To test two accounts at once, use a private window for the second.

### Stop everything

`Ctrl + C` in each terminal, then `docker compose down` in `projolink-backend`.

---

## 7. Useful options

**Simulator**

| Command | Effect |
|---|---|
| `python -m scripts.gateway_simulator` | S12 projector + B04 Internet stay broken |
| `… --heal-on-retest` | "Re-test" commands fix the fault |
| `… --healthy` | every room starts healthy |
| `… --chaos` | random faults and recoveries |
| `… --compat-fail` | compatibility check fails on port 8883 |
| `… --reset` | forget the rooms you fixed and go back to the S12 + B04 faults |

The simulator remembers each room's state in `scripts/.simulator_state.json`, like real
gateways would: a room you fixed stays fixed after a restart.

**Backend `.env`**

- `WATCHDOG_ENABLED=true` turns on gateway-offline detection. Use it only while the simulator
  runs, otherwise every room turns red after 90 s.

**Other pages**

- API documentation (try every endpoint): http://localhost:8000/api/docs
- Test e-mails (alerts, invitations, password resets): http://localhost:8025

---

## 8. Common problems

| Message | Fix |
|---|---|
| `tenant/user postgres.… not found` or `gaierror` | `DATABASE_URL` is wrong: copy it again from Supabase → Connect → **Session pooler**, check the password and its `%` encoding. |
| `[Errno 61] Connection refused` (MQTT) | Docker Desktop is closed or the broker is not started: `docker compose up -d`. |
| `mkdir /host_mnt/Users/…: operation not permitted` | macOS blocks Docker in that folder: move the project out of Downloads/Desktop/Documents. |
| `ModuleNotFoundError` (aiomqtt, fastapi…) or `argon2 … InvalidHashError` | Wrong Python. Delete `.venv`, run `conda deactivate` (Mac), then redo step 4. |
| Login page says the server is not reachable | Terminal 1 is not running `python run.py`, or it crashed: read its last lines. |
| "The ProjoLink server did not answer within 20 s" | The backend is stuck or cannot reach Supabase: restart `python run.py` and check your Internet. |
| `address already in use` (port 8000) | An old `python run.py` is still open: close it, or on Mac `lsof -i :8000` then `kill <PID>`. |
| The app opens on `localhost:3001` | Another `npm run dev` already uses 3000: close it and restart, then use http://localhost:3000. |
| `column … image_ready_sec does not exist` | Run `sql/002_before_after.sql` in the Supabase SQL Editor. |

---

## 9. Tests

```bash
cd projolink-backend && pip install -r requirements-dev.txt && pytest     # business logic
cd projolink-gateway && pip install -r requirements-dev.txt && pytest     # gateway drivers & managers
```

---

## 10. Working together with Git

Before you start working:
```bash
git pull
```
If `requirements.txt` changed: `pip install -r requirements.txt`.
If `package.json` changed: `npm install`.

After your changes:
```bash
git status                     # check that .env and node_modules are NOT listed
git add .
git commit -m "Short description of the change"
git push
```

More backend details (tables, API endpoints, architecture): `projolink-backend/README.md`.