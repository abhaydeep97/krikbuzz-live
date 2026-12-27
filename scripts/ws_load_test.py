"""Isolated real-time WebSocket load & audit test for Krikbuzz Live.

Spins up a real Uvicorn server against an isolated temporary SQLite DB with AI
mocked (zero Gemini API quota used), connects 50 concurrent WebSocket clients,
and verifies:
  - Strictly increasing sequence numbers
  - Persist-before-broadcast guarantee
  - Exact ordered reconnect replay (since=last_seq) with zero dupes/gaps
  - Restart recovery across server restarts
  - 50-client broadcast latency (avg, p95, max < 1000 ms)
  - Non-blocking broadcast while AI commentary takes 2.5s

Usage:
    cd backend
    .\.venv\Scripts\python.exe ..\scripts\ws_load_test.py
"""

from __future__ import annotations

import asyncio
import json
import os
import statistics
import sys
import tempfile
import threading
import time
from pathlib import Path

# Point backend at an isolated temp DB with AI disabled BEFORE importing app
_TMP_DIR = tempfile.TemporaryDirectory(prefix="krikbuzz_audit_")
_DB_PATH = Path(_TMP_DIR.name) / "audit.db"
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{_DB_PATH.as_posix()}"
os.environ["AI_PROVIDER"] = "mock"
os.environ["GEMINI_API_KEY"] = ""
os.environ["SIMULATOR_ENABLED"] = "false"  # Deterministic trigger control in audit
os.environ["REDIS_ENABLED"] = "false"

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
sys.path.insert(0, str(BACKEND_DIR))

import httpx
import sqlalchemy as sa
import uvicorn
import websockets

from app.core.config import get_settings
from app.core.database import AsyncSessionLocal, engine
from app.main import app
from app.models import Base
from app.models.ball import Ball
from app.models.match import Match
from app.simulator.runner import simulator_runner

PORT = 8765
HOST = "127.0.0.1"
WS_BASE = f"ws://{HOST}:{PORT}/ws"
HTTP_BASE = f"http://{HOST}:{PORT}"
NUM_CLIENTS = 50
NUM_LOAD_BALLS = 10


def percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, int(round((pct / 100.0) * (len(ordered) - 1)))))
    return ordered[idx]


class ServerThread:
    def __init__(self, port: int = PORT) -> None:
        self.port = port
        self.config = uvicorn.Config(app, host=HOST, port=port, log_level="error")
        self.server = uvicorn.Server(self.config)
        self.thread = threading.Thread(target=self.server.run, daemon=True)

    def start(self) -> None:
        self.thread.start()
        deadline = time.time() + 10
        while time.time() < deadline:
            try:
                r = httpx.get(f"http://{HOST}:{self.port}/api/health", timeout=1.0)
                if r.status_code == 200:
                    return
            except Exception:
                time.sleep(0.1)
        raise RuntimeError(f"Audit server on port {self.port} failed to start within 10s.")

    def stop(self) -> None:
        self.server.should_exit = True
        self.thread.join(timeout=8)


async def run_audit() -> None:
    get_settings.cache_clear()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    srv = ServerThread()
    srv.start()
    print(f"[AUDIT] Isolated server started on {HTTP_BASE} (DB: {_DB_PATH.name})")

    try:
        # --- Test A: Strictly increasing seq & persist-before-broadcast ---
        async with websockets.connect(f"{WS_BASE}?matchId=demo&since=0") as ws_check:
            ev = await simulator_runner.advance_one_ball("demo")
            recv = json.loads(await asyncio.wait_for(ws_check.recv(), timeout=2.0))
            assert recv["type"] == "ball" and recv["seq"] == ev["seq"] == 1

            async with AsyncSessionLocal() as s:
                row = (
                    await s.execute(sa.select(Ball).where(Ball.match_id == "demo", Ball.seq == 1))
                ).scalar_one_or_none()
            assert row is not None, "Ball was NOT persisted before broadcast!"
        print("[PASS] Persist-before-broadcast & initial seq=1 verified.")

        # --- Test B: Reconnect replay (disconnect at seq=5, miss 6..10, reconnect with since=5) ---
        for _ in range(4):
            await simulator_runner.advance_one_ball("demo")  # seq 2..5
        last_seen = 5

        for _ in range(5):
            await simulator_runner.advance_one_ball("demo")  # seq 6..10 (missed)

        replayed_seqs: list[int] = []
        async with websockets.connect(f"{WS_BASE}?matchId=demo&since={last_seen}") as ws_re:
            for _ in range(5):
                msg = json.loads(await asyncio.wait_for(ws_re.recv(), timeout=2.0))
                if msg["type"] == "ball":
                    replayed_seqs.append(msg["seq"])
            # Now generate 2 live balls while connected
            await simulator_runner.advance_one_ball("demo")  # 11
            await simulator_runner.advance_one_ball("demo")  # 12
            live_seqs: list[int] = []
            for _ in range(2):
                msg = json.loads(await asyncio.wait_for(ws_re.recv(), timeout=2.0))
                if msg["type"] == "ball":
                    live_seqs.append(msg["seq"])

        assert replayed_seqs == [6, 7, 8, 9, 10], f"Replay mismatch: {replayed_seqs}"
        assert live_seqs == [11, 12], f"Live resume mismatch: {live_seqs}"
        print(f"[PASS] Replay order verified: missed={replayed_seqs}, live={live_seqs} (0 dupes, 0 gaps)")

        # --- Test C: Non-blocking broadcast during slow 2.5s AI commentary ---
        import app.simulator.runner as runner_mod

        async def _slow_fake_ai(_facts):
            await asyncio.sleep(2.5)
            return ("Slow mock AI commentary.", "ai")

        orig_gen = runner_mod.generate_ball_commentary
        runner_mod.generate_ball_commentary = _slow_fake_ai
        # Force AI task execution branch without hitting real Gemini
        os.environ["AI_PROVIDER"] = "gemini"
        os.environ["GEMINI_API_KEY"] = "audit-fake-key-no-network"
        get_settings.cache_clear()
        try:
            async with websockets.connect(f"{WS_BASE}?matchId=demo&since=12") as ws_ai:
                t0 = time.perf_counter()
                await simulator_runner.advance_one_ball("demo")  # seq 13
                msg = json.loads(await asyncio.wait_for(ws_ai.recv(), timeout=2.0))
                ball_ms = (time.perf_counter() - t0) * 1000.0
                assert msg["type"] == "ball" and msg["seq"] == 13
                assert ball_ms < 500.0, f"Broadcast blocked by AI: {ball_ms:.1f}ms"
                print(f"[PASS] Non-blocking broadcast during 2.5s AI delay: ball delivered in {ball_ms:.1f} ms")
        finally:
            runner_mod.generate_ball_commentary = orig_gen
            os.environ["AI_PROVIDER"] = "mock"
            os.environ["GEMINI_API_KEY"] = ""
            get_settings.cache_clear()

        # --- Test D: 50 simultaneous WebSocket clients load test ---
        start_seq = 13
        expected_seqs = list(range(start_seq + 1, start_seq + 1 + NUM_LOAD_BALLS))
        send_times: dict[int, float] = {}
        received: list[list[int]] = [[] for _ in range(NUM_CLIENTS)]
        latencies_ms: list[float] = []
        ready_event = asyncio.Event()
        connected_count = 0
        count_lock = asyncio.Lock()

        async def client_worker(idx: int) -> None:
            nonlocal connected_count
            url = f"{WS_BASE}?matchId=demo&since={start_seq}"
            async with websockets.connect(url, open_timeout=10) as ws:
                async with count_lock:
                    connected_count += 1
                    if connected_count == NUM_CLIENTS:
                        ready_event.set()
                while len(received[idx]) < NUM_LOAD_BALLS:
                    raw = await asyncio.wait_for(ws.recv(), timeout=5.0)
                    msg = json.loads(raw)
                    if msg.get("type") != "ball":
                        continue
                    seq = int(msg["seq"])
                    recv_t = time.perf_counter()
                    if seq in send_times:
                        latencies_ms.append((recv_t - send_times[seq]) * 1000.0)
                    received[idx].append(seq)

        tasks = [asyncio.create_task(client_worker(i)) for i in range(NUM_CLIENTS)]
        await asyncio.wait_for(ready_event.wait(), timeout=10.0)
        print(f"[AUDIT] All {NUM_CLIENTS} WebSocket clients connected simultaneously.")

        for offset in range(1, NUM_LOAD_BALLS + 1):
            next_seq = start_seq + offset
            send_times[next_seq] = time.perf_counter()
            ev = await simulator_runner.advance_one_ball("demo")
            assert ev["seq"] == next_seq
            await asyncio.sleep(0.15)

        await asyncio.gather(*tasks)

        dupes = 0
        order_errors = 0
        missing = 0
        for i in range(NUM_CLIENTS):
            seqs = received[i]
            if len(seqs) != len(set(seqs)):
                dupes += len(seqs) - len(set(seqs))
            if seqs != expected_seqs:
                order_errors += 1
            missing += len(set(expected_seqs) - set(seqs))

        avg_ms = statistics.mean(latencies_ms) if latencies_ms else 0.0
        p95_ms = percentile(latencies_ms, 95)
        max_ms = max(latencies_ms) if latencies_ms else 0.0

        print(
            f"[LOAD TEST] clients={NUM_CLIENTS}, balls={NUM_LOAD_BALLS}, "
            f"total_deliveries={len(latencies_ms)}, missing={missing}, dupes={dupes}, order_errors={order_errors}"
        )
        print(
            f"[LATENCY] avg={avg_ms:.2f} ms | p95={p95_ms:.2f} ms | max={max_ms:.2f} ms"
        )
        assert missing == 0 and dupes == 0 and order_errors == 0
        assert max_ms < 1000.0, f"Max latency exceeded 1s: {max_ms:.2f} ms"

        # Wait briefly and check no seq reset after restart
        async with AsyncSessionLocal() as s:
            m_before = await s.get(Match, "demo")
            seq_before_restart = m_before.last_seq
            print(f"[AUDIT] State before restart: last_seq={seq_before_restart}, innings={m_before.current_innings_no}")
    finally:
        srv.stop()

    # --- Test E: Restart recovery on the SAME isolated DB ---
    srv2 = ServerThread(port=PORT + 1)
    srv2.start()
    try:
        ev_after = await simulator_runner.advance_one_ball("demo")
        assert ev_after["seq"] == seq_before_restart + 1, (
            f"Seq reset or jumped after restart: expected {seq_before_restart + 1}, got {ev_after['seq']}"
        )
        print(f"[PASS] Restart recovery verified: resumed strictly at seq={ev_after['seq']}")
    finally:
        srv2.stop()
        await engine.dispose()
        _TMP_DIR.cleanup()


if __name__ == "__main__":
    asyncio.run(run_audit())
