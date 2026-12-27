# Krikbuzz Live

**Every Ball. Every Moment.** — A production-ready real-time cricket match centre built with **FastAPI**, **SQLAlchemy 2.0 Async**, **PostgreSQL (Neon)**, **Redis**, **Native WebSockets**, **Gemini AI**, and **React + Vite + TypeScript + Tailwind CSS**.

## Features
- **Authentication & RBAC**: Argon2id password hashing, JWT Bearer tokens with expiry, DB-backed `fan`/`admin` roles, public signup locked to `fan`, environment-configured admin seed CLI (`python -m app.cli.seed_admin`).
- **Always-Running T20 Simulator**: Pure Python cricket scoring engine (`backend/app/simulator/engine.py`) with strike rotation, wides, no-balls, legal-ball overs formatting, run rate, target chase, cycle isolation, restart recovery, and monotonic `seq` numbers that never reset.
- **Real-Time WebSockets + Replay**: High-water-mark race-safe replay (`attach-buffer → DB replay → atomic lock queue drain → live`), bounded per-client queues so slow clients never block healthy fans, heartbeat ping/pong, client-side deduplication, exponential backoff with jitter, and REST gap recovery.
- **Predictions & Live Leaderboard**: 1-indexed over buckets (`0-5`, `6-10`, `11+`), atomic lock on first delivery (including extras), DB unique constraint against duplicate predictions, exact (`+10 pts`) / adjacent (`+3 pts`) scoring, incomplete final over `void` policy, live broadcast leaderboard.
- **Moderated Fan Chat**: Rolling 10s rate limit (5 messages/user, Redis ZSET with in-memory fallback), XSS sanitization + plain-text rendering, English/Hindi/Hinglish moderation (`422` blocked, fail-closed `503` on provider error).
- **Grounded AI (`gemini-flash-lite-latest`)**: Async non-blocking ball commentary (updates in place with `AI` badge + deterministic fallback), deterministic DB-backed **Ask Krikbuzz AI** Q&A with refusal for unknown questions, innings summaries, header-based API key auth (`x-goog-api-key`), concurrency cap, and fast-fail `429` handling.
- **Modern Responsive UI**: Dark/Light broadcast theme, sticky mobile scoreboard, bottom navigation, Recharts **Manhattan** (Runs per Over) & **Worm** (Cumulative Progression) charts, PWA app-shell service worker (never caches auth/API), offline cached scorecard with timestamp, opt-in browser wicket alerts, optional voice input.

## Repository Structure
- `backend/` — FastAPI server, Alembic migrations, SQLAlchemy models, pure cricket engine, simulator runner, WebSocket manager, AI/chat/prediction services, pytest suite.
- `frontend/` — React + Vite + TypeScript + Tailwind CSS + TanStack Query + Zustand + Recharts + Framer Motion + Vitest.
- `scripts/ws_load_test.py` — Real 50-client asyncio WebSocket load, replay, restart-recovery, and non-blocking AI audit script.
- `render.yaml` — Free-tier Render backend Blueprint (single instance, `₹0`).
- `frontend/vercel.json` — Vercel SPA rewrite & `/sw.js` cache headers.
- `docker-compose.yml` — Local PostgreSQL 16 + Redis 7 + Backend stack.
- `ARCHITECTURE.md` — Full Mermaid architecture, ER diagram, replay race-condition design, AI grounding, 100k scaling, and free-tier analysis.

## Local Setup (Windows PowerShell)

### 1. Backend (port 8000)
```powershell
cd backend
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```
- Copy `.env.example` to `.env` at the project root. For local SQLite dev, keep `DATABASE_URL=sqlite+aiosqlite:///./krikbuzz_dev.db`.
- Swagger UI: http://localhost:8000/docs · Health: http://localhost:8000/api/health

### 2. Optional Admin Seed
```powershell
cd backend
$env:ADMIN_SEED_EMAIL="admin@krikbuzz.live"
$env:ADMIN_SEED_PASSWORD="YourStrongPassword!2026"
$env:ADMIN_SEED_NAME="Krikbuzz Admin"
.\.venv\Scripts\python.exe -m app.cli.seed_admin
```

### 3. Frontend (port 5173)
```powershell
cd frontend
npm install
npm run dev
```
Open **http://localhost:5173**.

## Automated Testing & Verified Results

```powershell
# Backend tests (21 tests: auth, RBAC, cricket rules, predictions E2E, WS replay/chat, Neon URL normalizer)
cd backend
.\.venv\Scripts\python.exe -m pytest -v

# Isolated 50-client WebSocket load & audit test (0 Gemini quota used)
cd backend
.\.venv\Scripts\python.exe ..\scripts\ws_load_test.py

# Frontend unit tests & production build
cd frontend
npm test
npm run build
```

**Actual Measured 50-Client WebSocket Load Test Results (`scripts/ws_load_test.py`):**
- Concurrent clients: `50` · Balls broadcast: `10` · Total deliveries: `500`
- Missing: `0` · Duplicates: `0` · Order errors: `0`
- Latency (DB commit + fan-out + JSON parse): **`avg = 94.31 ms`**, **`p95 = 215.07 ms`**, **`max = 221.55 ms`** (`< 1000 ms` requirement passed)
- Non-blocking AI check (2.5s artificial AI delay): ball delivered in **`100.7 ms`**
- Replay check (`since=5`, missed `6..10`): replayed `[6, 7, 8, 9, 10]` then live `[11, 12]`
- Restart recovery: stopped at `seq=23`, resumed strictly at `seq=24`

## Free-Tier Deployment Guide (₹0 Budget)

### A. Free PostgreSQL on Neon
1. Sign up at https://neon.tech (no card required on Free plan).
2. Create a new project (e.g., `krikbuzz-live`).
3. Copy the pooled or direct **Connection string** (`postgresql://...`). Our backend `normalize_async_database_url()` automatically converts it to `postgresql+asyncpg://...` and maps `sslmode=require` / `channel_binding=require` to `connect_args={"ssl": True}` so both SQLAlchemy and Alembic work cleanly out of the box.
4. *(Optional)* Seed your admin user into Neon locally once:
   ```powershell
   $env:DATABASE_URL="YOUR_NEON_CONNECTION_STRING"
   $env:ADMIN_SEED_EMAIL="admin@krikbuzz.live"
   $env:ADMIN_SEED_PASSWORD="YourStrongPassword!2026"
   .\.venv\Scripts\python.exe -m app.cli.seed_admin
   ```

### B. Free FastAPI Backend on Render (`render.yaml`)
1. Push this repo to a **public GitHub repo** (after reviewing `git status` — `.env`, `.venv/`, `node_modules/`, and `*.db` are gitignored).
2. Go to https://render.com → **New → Web Service** (or **Blueprint** using `render.yaml`), choose **Free** plan (`$0/month`).
3. Settings:
   - **Root Directory:** `backend`
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - **Health Check Path:** `/api/health`
4. Set environment variables in Render Dashboard: `DATABASE_URL` (Neon URL), `JWT_SECRET_KEY` (32+ char random string), `CORS_ORIGINS` (your Vercel URL), `GEMINI_API_KEY`, `AI_PROVIDER=gemini`, `AI_MODEL=gemini-flash-lite-latest`, `SIMULATOR_ENABLED=true`, `SIMULATOR_BALL_INTERVAL_SECONDS=2.8`, `REDIS_ENABLED=false`, `ENVIRONMENT=production`.

### C. Free React Frontend on Vercel
1. Go to https://vercel.com → **Add New Project** → import your GitHub repo.
2. **Root Directory:** `frontend` · **Build Command:** `npm run build` · **Output Directory:** `dist`.
3. Environment Variables:
   - `VITE_API_BASE_URL=https://<your-render-service>.onrender.com`
   - `VITE_WS_BASE_URL=wss://<your-render-service>.onrender.com`
4. Deploy, then copy the final `https://<your-app>.vercel.app` URL back into Render's `CORS_ORIGINS`.

## Known Free-Tier Limitations (Honest Assessment)
- **Render Free Web Service Sleeping:** Spins down after ~15 minutes of zero inbound HTTP traffic. While asleep, the background simulator pauses until the next request wakes the server (first wake takes ~30–50s). True 24/7 uninterrupted simulation through Jan 31, 2027 cannot be guaranteed on free Render without an external wake-up/uptime ping or paid always-on compute.
- **Neon Free Storage Growth:** At 1 ball every `2.8s` = `~30,857 balls/day` (~1 KB/ball incl. indexes & commentary jobs ≈ `~30 MB/day`). On Neon Free (`0.5 GB` / `512 MB`), continuous 24/7 simulation fills storage in ~15–17 days unless old demo cycles are pruned periodically.
- **Gemini Free-Tier Quota:** At `1 ball / 2.8s` (~21 RPM, ~30,857 RPD), a free-tier Gemini API key will hit RPM/RPD caps during continuous 24/7 live commentary. Our backend handles `HTTP 429` cleanly by switching immediately to deterministic factual fallback commentary without blocking live scores or crashing.
- **Redis Scaling:** Disabled on ₹0 single-instance Render free tier (`REDIS_ENABLED=false`, `numInstances=1`), which safely prevents duplicate simulator instances. Redis Pub/Sub & distributed leader lock are implemented for multi-instance deployments.

## Mandatory API Contract

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /api/health` | Public | `{"status":"ok"}` |
| `POST /api/auth/signup` | Public | Always creates `fan`, returns `{token, user}` |
| `POST /api/auth/login` | Public | Returns `{token, user}` |
| `GET /api/matches` | Public | List matches with live summaries |
| `GET /api/matches/:id/balls?since=0` | Public | Replay balls `{"balls":[...]}` |
| `WS /ws?matchId=demo&since=0` | Public | Live events + race-safe replay |
| `POST /api/matches/:id/predictions` | Bearer JWT | `{innings, over, bucket}` |
| `GET /api/matches/:id/leaderboard` | Public | Ranked leaderboard |
| `POST /api/matches/:id/chat` | Bearer JWT | Rate-limited, moderated fan chat |
| `POST /api/matches/:id/ask` | Public (RL) | Grounded `{question}` → `{answer}` |
| `POST /api/matches/:id/simulate` | Admin JWT | Trigger one delivery manually |

## Tested vs Not Tested Matrix
- **Tested:** Auth/RBAC (`200`/`401`/`403`/`409`/`422`), T20 scoring rules, prediction locking/scoring/idempotency, chat XSS & English/Hinglish moderation, live Gemini commentary/moderation/Q&A/refusal (`gemini-flash-lite-latest`), 50-client WS load test & latency, reconnect replay, non-blocking AI broadcast, restart recovery, Neon URL normalization, frontend Vitest unit tests, TypeScript + Vite production build, repo secret scan (`0` findings).
- **Not Tested Locally:** Live Neon PostgreSQL Alembic migration (no Neon URL provisioned yet), live Render/Vercel deployment (awaiting user GitHub push), multi-instance Redis Pub/Sub failover (no Redis/Docker locally), automated Playwright browser-level network-drop replay (Playwright not installed locally).
