from app.services.ai_service import _deterministic_match_answer, moderate_chat_message
from app.services.chat_service import sanitize_chat_text
from app.services.prediction_service import bucket_for_runs, calculate_points
from app.simulator.engine import (
    SimState,
    apply_delivery,
    compute_required_run_rate,
    compute_run_rate,
    format_overs,
    init_innings_state,
)


def _sample_state(overs_limit: int = 2) -> SimState:
    return init_innings_state(
        innings_number=1,
        batting_team="Mumbai Blazers",
        bowling_team="Bengaluru Strikers",
        batting_order_ids=[f"bat-{i}" for i in range(11)],
        bowling_order_ids=[f"bowl-{i}" for i in range(5)],
        overs_limit=overs_limit,
    )


def test_overs_and_run_rate_math() -> None:
    assert format_overs(0) == "0.0"
    assert format_overs(1) == "0.1"
    assert format_overs(6) == "1.0"
    assert format_overs(7) == "1.1"
    assert format_overs(120) == "20.0"
    assert compute_run_rate(0, 0) == 0.0
    assert compute_run_rate(12, 6) == 12.0
    assert compute_run_rate(9, 6) == 9.0
    assert compute_required_run_rate(100, 70, 90, 20) == 6.0


def test_wides_noballs_and_strike_rotation() -> None:
    state = _sample_state()
    assert state.striker_id == "bat-0"

    # Wide does not count as a legal ball and keeps strike
    wd = apply_delivery(
        state,
        extra_type="wide",
        batter_runs=0,
        extra_runs=1,
        is_legal=False,
        is_wicket=False,
        wicket_type=None,
        event_code="WD",
    )
    assert wd.is_legal is False
    assert state.legal_balls == 0
    assert state.runs == 1
    assert state.wides == 1
    assert state.striker_id == "bat-0"

    # No-ball with 1 batter run adds 2 total, rotates strike, does not consume legal ball
    nb = apply_delivery(
        state,
        extra_type="no_ball",
        batter_runs=1,
        extra_runs=1,
        is_legal=False,
        is_wicket=False,
        wicket_type=None,
        event_code="NB+1",
    )
    assert nb.total_runs == 2
    assert state.legal_balls == 0
    assert state.runs == 3
    assert state.no_balls == 1
    assert state.striker_id == "bat-1"


def test_over_completion_and_bowler_rotation() -> None:
    state = _sample_state(overs_limit=2)
    initial_bowler = state.bowler_id
    for _ in range(5):
        out = apply_delivery(
            state,
            extra_type="none",
            batter_runs=0,
            extra_runs=0,
            is_legal=True,
            is_wicket=False,
            wicket_type=None,
            event_code="0",
        )
        assert out.over_completed is False
    sixth = apply_delivery(
        state,
        extra_type="none",
        batter_runs=0,
        extra_runs=0,
        is_legal=True,
        is_wicket=False,
        wicket_type=None,
        event_code="0",
    )
    assert sixth.over_completed is True
    assert sixth.display_over == "0.6"
    assert state.legal_balls == 6
    assert state.bowler_id != initial_bowler


def test_prediction_bucket_and_points() -> None:
    assert bucket_for_runs(0) == "0-5"
    assert bucket_for_runs(5) == "0-5"
    assert bucket_for_runs(6) == "6-10"
    assert bucket_for_runs(10) == "6-10"
    assert bucket_for_runs(11) == "11+"
    assert calculate_points("0-5", 3) == (10, True)
    assert calculate_points("0-5", 7) == (3, False)
    assert calculate_points("0-5", 14) == (0, False)
    assert calculate_points("11+", 8) == (3, False)
    assert calculate_points("6-10", 11) == (3, False)


def test_chat_xss_sanitization() -> None:
    cleaned = sanitize_chat_text('<script>alert("xss")</script>   Great shot!')
    assert "<script>" not in cleaned
    assert "&lt;script&gt;" in cleaned


async def test_moderation_blocks_english_and_hinglish_abuse() -> None:
    ok_allowed, _ = await moderate_chat_message("What a clean cover drive!")
    assert ok_allowed is True
    blocked_en, reason_en = await moderate_chat_message("you are an idiot")
    assert blocked_en is False and reason_en
    blocked_hi, reason_hi = await moderate_chat_message("chutiya player")
    assert blocked_hi is False and reason_hi


def test_deterministic_ai_answers_grounded_and_refuses_unknown() -> None:
    detail = {
        "current_innings_no": 1,
        "innings": [
            {
                "innings_number": 1,
                "batting_team": "Mumbai Blazers",
                "runs": 84,
                "wickets": 2,
                "overs": "9.0",
                "crr": 9.33,
                "rrr": None,
                "target_runs": None,
                "runs_needed": None,
                "balls_remaining": None,
                "extras": 4,
                "wides": 3,
                "no_balls": 1,
                "partnership": {"runs": 32, "balls": 18},
                "batting": [
                    {"name": "Rohan Deshmukh", "runs": 45, "balls": 28, "fours": 5, "sixes": 2, "strike_rate": 160.71},
                    {"name": "Kabir Sharma", "runs": 21, "balls": 14, "fours": 2, "sixes": 1, "strike_rate": 150.0},
                ],
                "bowling": [
                    {"name": "Deepak Tiwari", "wickets": 2, "runs": 19, "overs": "3.0"},
                ],
                "over_progression": [{"over": 9, "runs": 12, "wickets": 0}],
            }
        ],
    }
    assert "Rohan Deshmukh" in (_deterministic_match_answer("Who is the top scorer?", detail) or "")
    assert "9.33" in (_deterministic_match_answer("What is the current run rate?", detail) or "")
    assert "2" in (_deterministic_match_answer("How many wickets have fallen?", detail) or "")
    assert "12 runs" in (_deterministic_match_answer("How many runs were scored in the last over?", detail) or "")
    assert _deterministic_match_answer("What is the weather in Tokyo?", detail) is None


async def test_prediction_to_leaderboard_end_to_end(client, db_session) -> None:
    from app.models.ball import Ball
    from app.models.match import Innings, Match, MatchCycle, Player
    from app.services.prediction_service import get_leaderboard, score_completed_over

    # Create demo match, cycle, innings 1, and players
    match = Match(
        id="demo",
        title="Mumbai Blazers vs Bengaluru Strikers (Demo T20)",
        team_a="Mumbai Blazers",
        team_b="Bengaluru Strikers",
        overs_limit=20,
        is_demo=True,
        status="live",
        last_seq=0,
        current_innings_no=1,
    )
    db_session.add(match)
    await db_session.flush()

    cycle = MatchCycle(match_id="demo", cycle_number=1, status="live", current_innings_no=1)
    db_session.add(cycle)
    await db_session.flush()
    match.current_cycle_id = cycle.id

    inn = Innings(
        match_cycle_id=cycle.id,
        innings_number=1,
        batting_team="Mumbai Blazers",
        bowling_team="Bengaluru Strikers",
        status="live",
    )
    db_session.add(inn)

    p1 = Player(match_id="demo", team_name="Mumbai Blazers", name="Rohan", role="batter", batting_order=1)
    p2 = Player(match_id="demo", team_name="Mumbai Blazers", name="Aarav", role="batter", batting_order=2)
    b1 = Player(match_id="demo", team_name="Bengaluru Strikers", name="Deepak", role="bowler", batting_order=11)
    db_session.add_all([p1, p2, b1])
    await db_session.commit()

    # 1. Signup fan & submit prediction for innings 1, over 1, bucket "6-10"
    signup = await client.post(
        "/api/auth/signup",
        json={"email": "player1@example.com", "password": "password123", "name": "Player One"},
    )
    assert signup.status_code == 201
    token = signup.json()["token"]
    headers = {"Authorization": f"Bearer {token}"}

    pred = await client.post(
        "/api/matches/demo/predictions",
        json={"innings": 1, "over": 1, "bucket": "6-10"},
        headers=headers,
    )
    assert pred.status_code == 201

    # Duplicate prediction rejected (409)
    dup = await client.post(
        "/api/matches/demo/predictions",
        json={"innings": 1, "over": 1, "bucket": "0-5"},
        headers=headers,
    )
    assert dup.status_code == 409

    # 2. Insert 1st delivery of over 1 (wide) -> locks over 1 for late predictions
    db_session.add(
        Ball(
            match_id="demo",
            match_cycle_id=cycle.id,
            innings_id=inn.id,
            innings_number=1,
            seq=1,
            over_number=1,
            ball_in_over=1,
            display_over="0.0*",
            striker_id=p1.id,
            non_striker_id=p2.id,
            bowler_id=b1.id,
            batter_runs=0,
            extra_runs=1,
            total_runs=1,
            extra_type="wide",
            is_legal=False,
            is_wicket=False,
            event_code="WD",
        )
    )
    await db_session.commit()

    # Late prediction from another user rejected (409)
    s2 = await client.post(
        "/api/auth/signup",
        json={"email": "late@example.com", "password": "password123", "name": "Late Fan"},
    )
    late = await client.post(
        "/api/matches/demo/predictions",
        json={"innings": 1, "over": 1, "bucket": "0-5"},
        headers={"Authorization": f"Bearer {s2.json()['token']}"},
    )
    assert late.status_code == 409

    # 3. Finish over 1 totaling 8 runs (1 wide + 7 batter runs) -> exact match for "6-10" = 10 pts
    for idx, r in enumerate([1, 2, 0, 4, 0, 0], start=1):
        db_session.add(
            Ball(
                match_id="demo",
                match_cycle_id=cycle.id,
                innings_id=inn.id,
                innings_number=1,
                seq=idx + 1,
                over_number=1,
                ball_in_over=idx + 1,
                display_over=f"0.{idx}",
                striker_id=p1.id,
                non_striker_id=p2.id,
                bowler_id=b1.id,
                batter_runs=r,
                extra_runs=0,
                total_runs=r,
                extra_type="none",
                is_legal=True,
                is_wicket=False,
                event_code=str(r),
                over_completed=(idx == 6),
            )
        )
    await db_session.commit()

    scored = await score_completed_over(db_session, match_cycle_id=cycle.id, innings_number=1, over_number=1)
    assert scored == 1
    await db_session.commit()

    # 4. Leaderboard endpoint returns Player One with rank 1, 10 points, 1/1 exact
    lb_resp = await client.get("/api/matches/demo/leaderboard")
    assert lb_resp.status_code == 200
    lb = lb_resp.json()["leaderboard"]
    assert len(lb) == 1
    assert lb[0]["rank"] == 1
    assert lb[0]["username"] == "Player One"
    assert lb[0]["total_points"] == 10
    assert lb[0]["correct_predictions"] == 1
    assert lb[0]["total_predictions"] == 1

    # Scoring same over again must be idempotent (0 newly scored)
    assert await score_completed_over(db_session, match_cycle_id=cycle.id, innings_number=1, over_number=1) == 0
    assert (await get_leaderboard(db_session, "demo"))[0]["total_points"] == 10


def test_websocket_replay_heartbeat_and_chat_broadcast(tmp_path) -> None:
    """Verify WebSocket connection registration (ClientConnection hashability), replay, ping/pong, and live chat broadcast."""
    import asyncio
    from contextlib import asynccontextmanager

    from fastapi.testclient import TestClient
    from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

    from app.api import matches as matches_api
    from app.api import ws as ws_api
    from app.core.database import get_db
    from app.main import create_app
    from app.models import Base
    from app.models.ball import Ball
    from app.models.match import Innings, Match, MatchCycle, Player
    from app.websocket.manager import ConnectionManager

    db_file = tmp_path / "ws_test.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file}", connect_args={"check_same_thread": False})
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async def _seed() -> None:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        async with session_factory() as s:
            m = Match(id="demo", title="Demo", team_a="A", team_b="B", overs_limit=20, is_demo=True, status="live", last_seq=2)
            s.add(m)
            await s.flush()
            c = MatchCycle(match_id="demo", cycle_number=1, status="live", current_innings_no=1)
            s.add(c)
            await s.flush()
            m.current_cycle_id = c.id
            inn = Innings(match_cycle_id=c.id, innings_number=1, batting_team="A", bowling_team="B", status="live")
            s.add(inn)
            await s.flush()
            p1 = Player(match_id="demo", team_name="A", name="P1", role="batter", batting_order=1)
            p2 = Player(match_id="demo", team_name="A", name="P2", role="batter", batting_order=2)
            b1 = Player(match_id="demo", team_name="B", name="B1", role="bowler", batting_order=11)
            s.add_all([p1, p2, b1])
            await s.flush()
            for seq in (1, 2):
                s.add(
                    Ball(
                        match_id="demo",
                        match_cycle_id=c.id,
                        innings_id=inn.id,
                        innings_number=1,
                        seq=seq,
                        over_number=1,
                        ball_in_over=seq,
                        display_over=f"0.{seq}",
                        striker_id=p1.id,
                        non_striker_id=p2.id,
                        bowler_id=b1.id,
                        batter_runs=1,
                        extra_runs=0,
                        total_runs=1,
                        extra_type="none",
                        is_legal=True,
                        is_wicket=False,
                        event_code="1",
                    )
                )
            await s.commit()

    asyncio.run(_seed())

    app = create_app()

    @asynccontextmanager
    async def _noop_lifespan(_app):
        yield

    app.router.lifespan_context = _noop_lifespan

    async def _override_get_db():
        async with session_factory() as s:
            yield s

    fresh_manager = ConnectionManager()
    app.dependency_overrides[get_db] = _override_get_db
    original_session_local = ws_api.AsyncSessionLocal
    original_ws_mgr = ws_api.ws_manager
    original_matches_mgr = matches_api.ws_manager
    ws_api.AsyncSessionLocal = session_factory  # type: ignore[assignment]
    ws_api.ws_manager = fresh_manager
    matches_api.ws_manager = fresh_manager

    try:
        with TestClient(app) as client:
            with client.websocket_connect("/ws?matchId=demo&since=0") as ws:
                b1_ev = ws.receive_json()
                b2_ev = ws.receive_json()
                assert b1_ev["type"] == "ball" and b1_ev["seq"] == 1
                assert b2_ev["type"] == "ball" and b2_ev["seq"] == 2

                ws.send_text("ping")
                assert ws.receive_json() == {"type": "pong"}

                signup = client.post(
                    "/api/auth/signup",
                    json={"email": "chatfan@example.com", "password": "password123", "name": "Chat Fan"},
                )
                assert signup.status_code == 201
                token = signup.json()["token"]
                chat_resp = client.post(
                    "/api/matches/demo/chat",
                    json={"text": "What a shot!"},
                    headers={"Authorization": f"Bearer {token}"},
                )
                assert chat_resp.status_code == 201
                assert chat_resp.json()["message"]["created_at"].endswith("Z")

                chat_ev = ws.receive_json()
                assert chat_ev["type"] == "chat"
                assert chat_ev["text"] == "What a shot!"
                assert chat_ev["user_name"] == "Chat Fan"
    finally:
        ws_api.AsyncSessionLocal = original_session_local
        ws_api.ws_manager = original_ws_mgr
        matches_api.ws_manager = original_matches_mgr
        app.dependency_overrides.clear()
        asyncio.run(engine.dispose())


def test_normalize_async_database_url_for_neon_and_sqlite() -> None:
    from app.core.database import normalize_async_database_url

    # SQLite preserved untouched
    sq_url, sq_args = normalize_async_database_url("sqlite+aiosqlite:///./krikbuzz_dev.db")
    assert sq_url == "sqlite+aiosqlite:///./krikbuzz_dev.db"
    assert sq_args == {"check_same_thread": False}

    # Neon URL with libpq-only sslmode & channel_binding normalized cleanly for asyncpg
    neon_raw = "postgresql://user:pass@ep-cool.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require"
    neon_url, neon_args = normalize_async_database_url(neon_raw)
    assert neon_url == "postgresql+asyncpg://user:pass@ep-cool.us-east-2.aws.neon.tech/neondb"
    assert neon_args == {"ssl": True}

    # Legacy postgres:// scheme upgraded
    old_url, old_args = normalize_async_database_url("postgres://u:p@db.example.com/app?sslmode=require")
    assert old_url == "postgresql+asyncpg://u:p@db.example.com/app"
    assert old_args == {"ssl": True}

    # Neon host without sslmode still enforces TLS
    neon_no_q, neon_no_q_args = normalize_async_database_url("postgresql+asyncpg://u:p@ep-abc.neon.tech/neondb")
    assert neon_no_q.startswith("postgresql+asyncpg://")
    assert neon_no_q_args == {"ssl": True}


async def test_gemini_rate_limiter_priority_and_cooldown(monkeypatch) -> None:
    from app.core.config import get_settings
    from app.services import ai_service

    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-key-not-real")
    monkeypatch.setenv("AI_MAX_CALLS_PER_MINUTE", "4")
    monkeypatch.setenv("AI_COMMENTARY_MAX_CALLS_PER_MINUTE", "2")
    monkeypatch.setenv("AI_COMMENTARY_MIN_INTERVAL_SECONDS", "30")
    monkeypatch.setenv("AI_RATE_LIMIT_COOLDOWN_SECONDS", "60")
    monkeypatch.setenv("AI_COMMENTARY_ENABLED", "true")
    monkeypatch.setenv("AI_MODERATION_FAIL_CLOSED", "true")
    get_settings.cache_clear()
    ai_service._ai_rate_limiter.reset()

    # 1. First low-priority commentary call allowed; immediate 2nd blocked by min interval
    ok1, r1 = await ai_service._ai_rate_limiter.try_acquire("low")
    ok2, r2 = await ai_service._ai_rate_limiter.try_acquire("low")
    assert (ok1, r1) == (True, "ok")
    assert (ok2, r2) == (False, "commentary_interval")

    # 2. High-priority moderation / Ask AI still gets reserved slots
    h1, _ = await ai_service._ai_rate_limiter.try_acquire("high")
    h2, _ = await ai_service._ai_rate_limiter.try_acquire("high")
    assert h1 is True and h2 is True

    # 3. Triggering cooldown after HTTP 429 blocks both priorities immediately
    await ai_service._ai_rate_limiter.trigger_cooldown("120")
    assert ai_service._ai_rate_limiter.is_in_cooldown() is True
    assert (await ai_service._ai_rate_limiter.try_acquire("low")) == (False, "cooldown")
    assert (await ai_service._ai_rate_limiter.try_acquire("high")) == (False, "cooldown")

    # 4. Commentary falls back cleanly during cooldown without hitting network
    comm, src = await ai_service.generate_ball_commentary(
        {
            "display_over": "1.2",
            "bowler_name": "Deepak",
            "striker_name": "Rohan",
            "batter_runs": 4,
            "extra_type": "none",
            "total_runs": 4,
            "is_wicket": False,
            "wicket_type": None,
        }
    )
    assert src == "fallback" and "FOUR" in comm

    # 5. Fail-closed moderation preserved during cooldown (while obvious abuse still blocked)
    blocked, _ = await ai_service.moderate_chat_message("you are an idiot")
    assert blocked is False
    try:
        await ai_service.moderate_chat_message("nice shot!")
        raise AssertionError("Expected ModerationUnavailableError during cooldown when fail-closed")
    except ai_service.ModerationUnavailableError:
        pass

    # 6. Disabling commentary stops low-priority calls while high-priority stays allowed
    ai_service._ai_rate_limiter.reset()
    monkeypatch.setenv("AI_COMMENTARY_ENABLED", "false")
    get_settings.cache_clear()
    assert (await ai_service._ai_rate_limiter.try_acquire("low")) == (False, "commentary_disabled")
    assert (await ai_service._ai_rate_limiter.try_acquire("high")) == (True, "ok")


async def test_http_429_triggers_shared_cooldown_without_retry_storm(monkeypatch) -> None:
    import httpx
    from app.core.config import get_settings
    from app.services import ai_service

    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-key-not-real")
    monkeypatch.setenv("AI_MAX_RETRIES", "2")
    monkeypatch.setenv("AI_RATE_LIMIT_COOLDOWN_SECONDS", "60")
    get_settings.cache_clear()
    ai_service._ai_rate_limiter.reset()

    calls = 0

    async def _fake_post(self, url, **kwargs):
        nonlocal calls
        calls += 1
        return httpx.Response(429, headers={"Retry-After": "90"}, json={"error": "quota"})

    monkeypatch.setattr(httpx.AsyncClient, "post", _fake_post)

    # First call hits 429 once -> immediately triggers cooldown (no retry storm)
    res1 = await ai_service._call_gemini_json(
        system_prompt="s", user_prompt="u", priority="high"
    )
    assert res1 is None
    assert calls == 1
    assert ai_service._ai_rate_limiter.is_in_cooldown() is True

    # Second call short-circuits cleanly without making any HTTP request
    res2 = await ai_service._call_gemini_json(
        system_prompt="s", user_prompt="u", priority="high"
    )
    assert res2 is None
    assert calls == 1
