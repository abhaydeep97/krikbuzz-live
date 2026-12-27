# Krikbuzz Live — Architecture

## 1. System Architecture

```mermaid
flowchart LR
    subgraph Clients["Clients (Web / Mobile / PWA)"]
        Browser["React + Vite + TS Frontend"]
        AdminUI["Admin Controls"]
    end

    subgraph Edge["Hosting / Reverse Proxy"]
        Vercel["Vercel (Static Frontend, HTTPS)"]
        LB["Render TLS / WSS Edge"]
    end

    subgraph Backend["FastAPI Backend (1..N Instances)"]
        API["REST API (/api/*)"]
        WS["WebSocket Manager (/ws)"]
        Sim["T20 Match Simulator (Single Leader)"]
        Workers["Async AI Commentary Tasks"]
    end

    subgraph Data["State & Coordination"]
        PG[("PostgreSQL (Neon / PG16)")]
        Redis[("Redis 7 (Optional Multi-Instance)")]
    end

    subgraph AI["AI Layer (Configurable)"]
        Gemini["Gemini API (gemini-flash-lite-latest)"]
    end

    Browser -->|HTTPS| Vercel
    Browser -->|HTTPS /api/*| LB
    Browser -->|WSS /ws?matchId=demo&since=N| LB
    AdminUI -->|JWT Bearer (admin)| LB
    LB --> API
    LB --> WS
    API --> PG
    API -.->|Optional| Redis
    Sim -.->|Leader Lock| Redis
    Sim -->|Atomic Commit (seq++)| PG
    Sim -->|Broadcast Ball| WS
    Sim -.->|Pub/Sub Fan-out| Redis
    Redis -.->|Subscribe| WS
    Workers -->|Header Auth x-goog-api-key| Gemini
    Workers -->|Save + Broadcast commentary_update| PG
    Workers --> WS
    API -->|Moderation / Ask the Match| Gemini
```

## 2. Database ER Diagram

```mermaid
erDiagram
    USERS ||--o{ PREDICTIONS : places
    USERS ||--o{ CHAT_MESSAGES : sends
    MATCHES ||--o{ MATCH_CYCLES : runs
    MATCHES ||--o{ PLAYERS : defines
    MATCHES ||--o{ BALLS : records
    MATCHES ||--o{ CHAT_MESSAGES : hosts
    MATCH_CYCLES ||--o{ INNINGS : contains
    MATCH_CYCLES ||--o{ BALLS : groups
    MATCH_CYCLES ||--o{ PREDICTIONS : scopes
    MATCH_CYCLES ||--o{ INNINGS_SUMMARIES : summarizes
    INNINGS ||--o{ BALLS : tracks
    INNINGS ||--o| INNINGS_SUMMARIES : produces
    BALLS ||--o| COMMENTARY_JOBS : triggers
    PLAYERS ||--o{ BALLS : "striker/non-striker/bowler"

    USERS {
        string id PK
        string email UK
        string name
        string password_hash
        string role
        bool is_active
        datetime created_at
    }
    MATCHES {
        string id PK
        string title
        string team_a
        string team_b
        int overs_limit
        bool is_demo
        string status
        string current_cycle_id
        int last_seq
        int current_innings_no
    }
    MATCH_CYCLES {
        string id PK
        string match_id FK
        int cycle_number
        string status
        string winner
        int target_runs
        int current_innings_no
        json sim_state_json
    }
    PLAYERS {
        string id PK
        string match_id FK
        string team_name
        string name
        string role
        int batting_order
    }
    INNINGS {
        string id PK
        string match_cycle_id FK
        int innings_number
        string batting_team
        string bowling_team
        int runs
        int wickets
        int legal_balls
        int extras
        int target_runs
        string status
    }
    BALLS {
        string id PK
        string match_id FK
        string match_cycle_id FK
        string innings_id FK
        int innings_number
        int seq UK
        int over_number
        int ball_in_over
        string display_over
        string striker_id FK
        string non_striker_id FK
        string bowler_id FK
        int batter_runs
        int extra_runs
        int total_runs
        string extra_type
        bool is_legal
        bool is_wicket
        string event_code
        text commentary
        string commentary_source
    }
    PREDICTIONS {
        string id PK
        string user_id FK
        string match_id FK
        string match_cycle_id FK
        int innings_number
        int over_number
        string bucket
        int actual_runs
        int points
        string status
    }
    CHAT_MESSAGES {
        string id PK
        string match_id FK
        string match_cycle_id FK
        string user_id FK
        string user_name
        text text
        string moderation_status
    }
    COMMENTARY_JOBS {
        string id PK
        string ball_id FK
        string match_id FK
        int seq
        string status
        int attempts
    }
    INNINGS_SUMMARIES {
        string id PK
        string match_cycle_id FK
        string innings_id FK
        int innings_number
        text summary_text
        json highlights
        string source
    }
```

## 3. Ball Simulator Lifecycle
- Pure Python scoring engine (`backend/app/simulator/engine.py`) is strictly decoupled from FastAPI, SQLAlchemy, and WebSockets.
- Always-running `demo` match loops continuously even with zero connected clients.
- `runner.py` uses **drift-compensated scheduling** (`max(0.05, interval - elapsed)`) with `SIMULATOR_BALL_INTERVAL_SECONDS=2.8` so consecutive balls stay strictly under 3.0s.
- `matches.last_seq` increments monotonically forever across cycles and server restarts; `match_cycles` isolates predictions and scorecards per cycle.
- `match_cycles.sim_state_json` snapshots striker, non-striker, bowler, batting queue, and bowling rotation for exact restart recovery.
- Every delivery is **committed to the database before broadcast** and before spawning the async AI commentary task.
- Single-instance Render free plan (`numInstances=1`) prevents duplicate simulators; Redis distributed leader lock (`SET NX PX`) protects multi-instance scaling.

## 4. WebSocket Replay & Race-Condition Prevention

```mermaid
sequenceDiagram
    participant C as Client (lastSeq=5)
    participant WS as FastAPI /ws
    participant M as ConnectionManager
    participant DB as PostgreSQL

    C->>WS: Connect /ws?matchId=demo&since=5
    WS->>M: register(socket, "demo", since=5)
    Note over M: buffering=True, replay_buffer=[]
    WS->>DB: SELECT balls WHERE seq > 5 ORDER BY seq ASC
    DB-->>WS: [6, 7, 8, 9, 10]
    Note over M: Live ball 11 arrives -> queued in replay_buffer
    M->>C: Replay [6, 7, 8, 9, 10] strictly ascending
    M->>M: Acquire _lock: dedupe replay_buffer [11] -> send_queue, set buffering=False
    M->>C: Start _writer_loop -> sends [11], then live [12, ...]
```

**Why this prevents race conditions (confirmed & fixed during audit):**
- Originally, `buffering=False` was set *before* draining `replay_buffer`, creating a tiny window where a newer live ball could advance `last_sent_seq` and drop buffered balls.
- The fixed implementation moves all buffered events into the per-client `send_queue` **atomically under `self._lock` before flipping `buffering=False`**.
- `ClientConnection` uses `@dataclass(eq=False)` for identity-based hashing inside `self._rooms`.
- WebSocket `pong` heartbeats enqueue into `send_queue` so they never race with concurrent broadcasts on the same socket.
- Bounded per-client queues (`maxsize=250`) isolate slow clients without blocking healthy fans.
- Frontend `useWebSocket.ts` reconnects with exponential backoff + jitter, sends `since=lastSeq`, deduplicates in `matchStore.ts`, and falls back to `GET /api/matches/:id/balls?since=...` if a gap is detected.

## 5. Measured WebSocket Load Test Results (`scripts/ws_load_test.py`)
Run against an isolated temporary SQLite database with AI mocked (0 Gemini quota used):
- **50 simultaneous WebSocket clients**, **10 live balls** (`500` total deliveries)
- **Missing:** `0` · **Duplicates:** `0` · **Order errors:** `0`
- **Delivery latency (DB commit + fan-out + JSON parse):**
  - **Average:** `94.31 ms`
  - **p95:** `215.07 ms`
  - **Maximum:** `221.55 ms` *(well below the `1000 ms` limit)*
- **Non-blocking AI check:** With a `2.5s` artificial AI commentary delay, live ball `seq=13` delivered in **`100.7 ms`**.
- **Reconnect replay:** Disconnected at `seq=5`, missed `6..10`, reconnected with `since=5` → received `[6, 7, 8, 9, 10]` then live `[11, 12]`.
- **Restart recovery:** Server stopped at `last_seq=23`, restarted against same DB → resumed strictly at `seq=24`.

## 6. Prediction Locking & Scoring Flow
- Overs are **1-indexed** (`over: 1` = `0.1..0.6`, `over: 2` = `1.1..1.6`).
- Unique constraint: `(user_id, match_cycle_id, innings_number, over_number)` prevents duplicates under concurrent requests.
- Locked server-side the moment **any** delivery (including wide or no-ball) exists for that over.
- Scored atomically once on over completion (including extras): exact bucket **`+10`**, adjacent **`+3`**, non-adjacent **`0`**.
- **Incomplete final overs** (all-out or target chased mid-over) are marked `void` (`0` pts, excluded from accuracy totals).

## 7. AI Grounding & Hallucination Prevention
- **Configured Model:** `gemini-flash-lite-latest` (verified `HTTP 200` on `generateContent`; `gemini-2.0-flash`, `gemini-2.5-flash`, and `gemini-2.5-flash-lite` returned `404` for new users).
- **Secret-Safe Auth:** Sends API key via `x-goog-api-key` HTTP header (never query string `?key=`), preventing key exposure in exception URLs/logs.
- **Rate-Limit & Quota Guard:** `asyncio.Semaphore` caps concurrency (`AI_MAX_CONCURRENCY=4`). On `HTTP 429`, does not retry-storm — immediately falls back to deterministic factual text.
- **Ball Commentary:** Asynchronous background task, strictly JSON facts input, updates existing ball row & UI card in place via `commentary_update` event.
- **Ask Krikbuzz AI:** Deterministic Python/SQL calculators answer numeric questions directly (top scorer, CRR, RRR, target, wickets, sixes, last over, partnership, extras). Open-ended questions pass compact verified JSON facts with prompt-injection delimiting (`<<<...>>>`) and strict refusal instructions.
- **Chat Moderation:** Deterministic English/Hindi/Hinglish filter + structured Gemini JSON moderation (`allowed`, `reason`). Fails **closed (`HTTP 503`)** if Gemini is unavailable so unmoderated messages are never broadcast.

## 8. Security Decisions
- Argon2id password hashing (`argon2-cffi`).
- HS256 JWT Bearer tokens with UTC `iat`/`exp`; frontend stores token in memory + tab-scoped `sessionStorage` (never `localStorage`).
- Public signup hardcodes `role="fan"` and ignores any supplied role field.
- `require_admin` reads the persisted DB user role (spoofed JWT claims rejected with `403`).
- Chat messages escaped server-side (`html.escape`) and rendered as plain text in React (XSS-safe).
- Production startup fails fast if `JWT_SECRET_KEY` is weak/placeholder.

## 9. Scaling Strategy for 100,000 Concurrent Fans & Bottlenecks
- **Architecture:** Stateless FastAPI REST pods + dedicated WebSocket gateway pods (10–20 pods × 5k–10k sockets each on uvloop/epoll) + Redis Pub/Sub (or Streams/Kafka) for 1-to-N fan-out + PgBouncer + PostgreSQL read replicas + CDN for static assets.
- **Expected Bottlenecks & Trade-offs:**
  - *Single-writer DB row contention* on `matches.last_seq` (negligible for 1 match at 1 ball/2.8s; shard per `match_id` for thousands of simultaneous matches).
  - *Reconnect thundering herd* after a network flap (mitigated by client jittered exponential backoff + Redis ring buffer of recent balls for replay).
  - *Per-socket RAM footprint* (~25–50 KB/socket → ~2.5–5 GB RAM cluster-wide for 100k sockets).
  - *Free-tier constraints:* Render free tier sleeps after ~15 min idle, Neon free DB has `0.5 GB` storage (~15–17 days at ~30 MB/day continuous simulation), and Gemini free tier quota will cap sustained 24/7 commentary calls (~30.8k balls/day).
