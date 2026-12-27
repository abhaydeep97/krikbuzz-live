"""Persistent always-running match simulator orchestrator with restart recovery and async AI jobs."""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import AsyncSessionLocal
from app.core.security import utcnow
from app.models.ball import Ball, CommentaryJob, InningsSummary
from app.models.match import Innings, Match, MatchCycle, Player
from app.services.ai_service import build_innings_summary_highlights, generate_ball_commentary
from app.services.prediction_service import (
    get_leaderboard,
    score_completed_over,
    void_incomplete_over,
)
from app.services.stats_service import build_match_detail, load_players_map, serialize_ball_event
from app.simulator.engine import (
    TEAM_A_NAME,
    TEAM_A_SQUAD,
    TEAM_B_NAME,
    TEAM_B_SQUAD,
    SimState,
    build_fallback_commentary,
    generate_next_delivery,
    init_innings_state,
)
from app.websocket.manager import ws_manager

logger = logging.getLogger(__name__)


class MatchSimulatorRunner:
    def __init__(self) -> None:
        self._task: asyncio.Task[None] | None = None
        self._bg_tasks: set[asyncio.Task[None]] = set()
        self._stop_event = asyncio.Event()
        self._sim_lock = asyncio.Lock()
        self._running = False
        self._last_tick_at: str | None = None

    @property
    def is_running(self) -> bool:
        return self._running

    @property
    def last_tick_at(self) -> str | None:
        return self._last_tick_at

    async def ensure_demo_match_ready(self, session: AsyncSession, match_id: str | None = None) -> Match:
        """Create demo match, 22 players, and initial live cycle/innings if absent."""
        settings = get_settings()
        target_id = match_id or settings.simulator_match_id

        match = await session.get(Match, target_id)
        if match is None:
            match = Match(
                id=target_id,
                title=f"{TEAM_A_NAME} vs {TEAM_B_NAME} (Demo T20)",
                team_a=TEAM_A_NAME,
                team_b=TEAM_B_NAME,
                overs_limit=20,
                is_demo=True,
                status="live",
                last_seq=0,
                current_innings_no=1,
            )
            session.add(match)
            await session.flush()

        # Ensure squads exist
        existing_players = list(
            (await session.execute(select(Player).where(Player.match_id == match.id))).scalars().all()
        )
        if not existing_players:
            for idx, (name, role) in enumerate(TEAM_A_SQUAD, start=1):
                session.add(
                    Player(
                        match_id=match.id,
                        team_name=match.team_a,
                        name=name,
                        role=role,
                        batting_order=idx,
                    )
                )
            for idx, (name, role) in enumerate(TEAM_B_SQUAD, start=1):
                session.add(
                    Player(
                        match_id=match.id,
                        team_name=match.team_b,
                        name=name,
                        role=role,
                        batting_order=idx,
                    )
                )
            await session.flush()

        # Ensure live cycle exists
        cycle = await session.get(MatchCycle, match.current_cycle_id) if match.current_cycle_id else None
        if cycle is None or cycle.status != "live":
            await self._start_new_cycle(session, match)

        await session.commit()
        return match

    async def _start_new_cycle(self, session: AsyncSession, match: Match) -> MatchCycle:
        players = list(
            (
                await session.execute(
                    select(Player).where(Player.match_id == match.id).order_by(Player.batting_order.asc())
                )
            )
            .scalars()
            .all()
        )
        team_a_ids = [p.id for p in players if p.team_name == match.team_a]
        team_b_ids = [p.id for p in players if p.team_name == match.team_b]
        # Bowlers are typically orders 11..7 (allrounders + specialist bowlers)
        bowling_b = list(reversed(team_b_ids[5:]))

        max_cycle = (
            await session.execute(
                select(func.coalesce(func.max(MatchCycle.cycle_number), 0)).where(
                    MatchCycle.match_id == match.id
                )
            )
        ).scalar_one()

        sim_state = init_innings_state(
            innings_number=1,
            batting_team=match.team_a,
            bowling_team=match.team_b,
            batting_order_ids=team_a_ids,
            bowling_order_ids=bowling_b,
            overs_limit=match.overs_limit,
        )

        cycle = MatchCycle(
            match_id=match.id,
            cycle_number=int(max_cycle) + 1,
            status="live",
            current_innings_no=1,
            sim_state_json=sim_state.to_dict(),
        )
        session.add(cycle)
        await session.flush()

        innings_1 = Innings(
            match_cycle_id=cycle.id,
            innings_number=1,
            batting_team=match.team_a,
            bowling_team=match.team_b,
            status="live",
        )
        session.add(innings_1)
        await session.flush()

        match.current_cycle_id = cycle.id
        match.current_innings_no = 1
        match.status = "live"
        return cycle

    async def advance_one_ball(self, match_id: str) -> dict[str, Any]:
        """Atomically generate, persist, score predictions, and broadcast one delivery."""
        async with self._sim_lock:
            async with AsyncSessionLocal() as session:
                ball_event, leaderboard_changed, completed_innings_info, job_facts = (
                    await self._step_in_session(session, match_id)
                )

            # Broadcast immediately — NEVER wait for AI commentary!
            await ws_manager.broadcast(match_id, ball_event)
            self._last_tick_at = utcnow().isoformat()

            if leaderboard_changed:
                async with AsyncSessionLocal() as session:
                    lb = await get_leaderboard(session, match_id)
                await ws_manager.broadcast(
                    match_id,
                    {"type": "leaderboard_update", "match_id": match_id, "leaderboard": lb},
                )

            if completed_innings_info is not None:
                await ws_manager.broadcast(
                    match_id,
                    {"type": "innings_summary", "match_id": match_id, **completed_innings_info},
                )

            # Spawn asynchronous AI commentary job
            task = asyncio.create_task(self._process_commentary_job(job_facts))
            self._bg_tasks.add(task)
            task.add_done_callback(self._bg_tasks.discard)

            return ball_event

    async def _step_in_session(
        self, session: AsyncSession, match_id: str
    ) -> tuple[dict[str, Any], bool, dict[str, Any] | None, dict[str, Any]]:
        match = await self.ensure_demo_match_ready(session, match_id)
        player_map = await load_players_map(session, match.id)
        cycle = await session.get(MatchCycle, match.current_cycle_id)
        assert cycle is not None

        if cycle.status != "live":
            cycle = await self._start_new_cycle(session, match)

        state = SimState.from_dict(cycle.sim_state_json or {})
        innings_res = await session.execute(
            select(Innings).where(
                Innings.match_cycle_id == cycle.id,
                Innings.innings_number == state.innings_number,
            )
        )
        innings = innings_res.scalar_one()

        outcome = generate_next_delivery(state)

        # Monotonic sequence number — NEVER resets!
        match.last_seq += 1
        seq = match.last_seq

        striker_name = player_map[outcome.striker_id].name if outcome.striker_id in player_map else "Batter"
        bowler_name = player_map[outcome.bowler_id].name if outcome.bowler_id in player_map else "Bowler"

        fallback_text = build_fallback_commentary(
            display_over=outcome.display_over,
            bowler_name=bowler_name,
            striker_name=striker_name,
            batter_runs=outcome.batter_runs,
            extra_type=outcome.extra_type,
            total_runs=outcome.total_runs,
            is_wicket=outcome.is_wicket,
            wicket_type=outcome.wicket_type,
        )

        ball = Ball(
            match_id=match.id,
            match_cycle_id=cycle.id,
            innings_id=innings.id,
            innings_number=outcome.innings_number,
            seq=seq,
            over_number=outcome.over_number,
            ball_in_over=outcome.ball_in_over,
            display_over=outcome.display_over,
            striker_id=outcome.striker_id,
            non_striker_id=outcome.non_striker_id,
            bowler_id=outcome.bowler_id,
            batter_runs=outcome.batter_runs,
            extra_runs=outcome.extra_runs,
            total_runs=outcome.total_runs,
            extra_type=outcome.extra_type,
            is_legal=outcome.is_legal,
            is_wicket=outcome.is_wicket,
            wicket_type=outcome.wicket_type,
            dismissed_player_id=outcome.dismissed_player_id,
            event_code=outcome.event_code,
            commentary=fallback_text,
            commentary_source="fallback",
            over_completed=outcome.over_completed,
            innings_completed=outcome.innings_completed,
            match_completed=outcome.match_completed,
        )
        session.add(ball)
        await session.flush()

        # Sync innings totals from simulator state
        innings.runs = state.runs
        innings.wickets = state.wickets
        innings.legal_balls = state.legal_balls
        innings.extras = state.extras
        innings.wides = state.wides
        innings.no_balls = state.no_balls

        job = CommentaryJob(
            ball_id=ball.id,
            match_id=match.id,
            seq=seq,
            status="pending",
        )
        session.add(job)

        leaderboard_changed = False
        if outcome.over_completed:
            scored_cnt = await score_completed_over(
                session,
                match_cycle_id=cycle.id,
                innings_number=outcome.innings_number,
                over_number=outcome.over_number,
            )
            leaderboard_changed = scored_cnt > 0
        elif outcome.innings_completed:
            # Incomplete final over (all-out or chased mid-over) -> void pending predictions
            await void_incomplete_over(
                session,
                match_cycle_id=cycle.id,
                innings_number=outcome.innings_number,
                over_number=outcome.over_number,
            )

        completed_innings_info: dict[str, Any] | None = None
        if outcome.innings_completed:
            innings.status = "completed"
            innings.ended_at = utcnow()
            await session.flush()

            detail = await build_match_detail(session, match)
            inn_card = next(
                (i for i in detail.get("innings", []) if i["innings_number"] == outcome.innings_number),
                None,
            )
            if inn_card:
                summary_text, highlights = build_innings_summary_highlights(inn_card)
                summary_row = InningsSummary(
                    match_cycle_id=cycle.id,
                    innings_id=innings.id,
                    innings_number=outcome.innings_number,
                    summary_text=summary_text,
                    highlights=highlights,
                    source="fallback",
                )
                session.add(summary_row)
                completed_innings_info = {
                    "innings_number": outcome.innings_number,
                    "summary_text": summary_text,
                    "highlights": highlights,
                    "source": "fallback",
                }

            if outcome.innings_number == 1 and not outcome.match_completed:
                # Start innings 2
                target = state.runs + 1
                cycle.target_runs = target
                cycle.current_innings_no = 2
                match.current_innings_no = 2

                players_sorted = sorted(player_map.values(), key=lambda p: p.batting_order)
                team_b_ids = [p.id for p in players_sorted if p.team_name == match.team_b]
                team_a_ids = [p.id for p in players_sorted if p.team_name == match.team_a]
                bowling_a = list(reversed(team_a_ids[5:]))

                new_state = init_innings_state(
                    innings_number=2,
                    batting_team=match.team_b,
                    bowling_team=match.team_a,
                    batting_order_ids=team_b_ids,
                    bowling_order_ids=bowling_a,
                    overs_limit=match.overs_limit,
                    target_runs=target,
                    innings_1_runs=state.runs,
                    innings_1_team=match.team_a,
                )
                cycle.sim_state_json = new_state.to_dict()
                innings_2 = Innings(
                    match_cycle_id=cycle.id,
                    innings_number=2,
                    batting_team=match.team_b,
                    bowling_team=match.team_a,
                    target_runs=target,
                    status="live",
                )
                session.add(innings_2)
            elif outcome.match_completed:
                cycle.status = "completed"
                cycle.winner = outcome.winner
                cycle.result_summary = outcome.result_summary
                cycle.ended_at = utcnow()
                cycle.sim_state_json = state.to_dict()
                # Loop forever: immediately spin up a fresh demo cycle on next tick!
                await self._start_new_cycle(session, match)
        else:
            cycle.sim_state_json = state.to_dict()

        ball_event = serialize_ball_event(
            ball,
            player_map,
            innings_runs=innings.runs,
            innings_wickets=innings.wickets,
            innings_legal_balls=innings.legal_balls,
            overs_limit=match.overs_limit,
            target_runs=innings.target_runs,
        )
        ball_event["result_summary"] = outcome.result_summary

        job_facts = {
            "job_id": job.id,
            "ball_id": ball.id,
            "match_id": match.id,
            "seq": seq,
            "display_over": outcome.display_over,
            "bowler_name": bowler_name,
            "striker_name": striker_name,
            "batter_runs": outcome.batter_runs,
            "extra_runs": outcome.extra_runs,
            "total_runs": outcome.total_runs,
            "extra_type": outcome.extra_type,
            "is_wicket": outcome.is_wicket,
            "wicket_type": outcome.wicket_type,
        }

        await session.commit()
        return ball_event, leaderboard_changed, completed_innings_info, job_facts

    async def _process_commentary_job(self, facts: dict[str, Any]) -> None:
        settings = get_settings()
        # Only attempt AI commentary when enabled and Gemini key is configured;
        # the factual fallback line was already committed & broadcast with the ball.
        if (
            not settings.ai_commentary_enabled
            or settings.ai_provider != "gemini"
            or not settings.gemini_api_key
        ):
            return
        try:
            text, source = await generate_ball_commentary(facts)
            async with AsyncSessionLocal() as session:
                ball = await session.get(Ball, facts["ball_id"])
                job = await session.get(CommentaryJob, facts["job_id"])
                if ball and source == "ai":
                    ball.commentary = text
                    ball.commentary_source = source
                if job:
                    job.status = "completed"
                    job.attempts += 1
                    job.completed_at = utcnow()
                await session.commit()
            # Only broadcast an update when AI actually produced new commentary;
            # fallback commentary was already delivered with the initial ball event.
            if source == "ai":
                await ws_manager.broadcast(
                    facts["match_id"],
                    {
                        "type": "commentary_update",
                        "match_id": facts["match_id"],
                        "seq": facts["seq"],
                        "commentary": text,
                        "commentary_source": source,
                    },
                )
        except Exception as exc:
            logger.warning("Commentary job failed for seq %s: %s", facts.get("seq"), exc)

    async def start(self) -> None:
        settings = get_settings()
        if self._running:
            return
        async with AsyncSessionLocal() as session:
            await self.ensure_demo_match_ready(session, settings.simulator_match_id)

        if not settings.simulator_enabled:
            logger.info("Simulator disabled via SIMULATOR_ENABLED=false.")
            return

        self._stop_event.clear()
        self._running = True
        self._task = asyncio.create_task(self._loop())
        logger.info(
            "Match simulator started for '%s' (interval %.1fs)",
            settings.simulator_match_id,
            settings.simulator_ball_interval_seconds,
        )

    async def _loop(self) -> None:
        settings = get_settings()
        match_id = settings.simulator_match_id
        interval = settings.simulator_ball_interval_seconds
        redis_client: Any = None
        if settings.redis_enabled:
            try:
                import redis.asyncio as aioredis

                redis_client = aioredis.from_url(settings.redis_url, decode_responses=True)
            except Exception:
                redis_client = None

        while not self._stop_event.is_set():
            tick_start = time.monotonic()
            try:
                has_lock = True
                if redis_client is not None:
                    try:
                        # Short-lived distributed leader lock across multiple backend instances
                        lock_ttl_ms = max(2000, int(interval * 900))
                        has_lock = bool(
                            await redis_client.set(
                                f"krikbuzz:simlock:{match_id}",
                                str(id(self)),
                                nx=True,
                                px=lock_ttl_ms,
                            )
                        )
                    except Exception:
                        has_lock = True

                if has_lock:
                    await self.advance_one_ball(match_id)
            except Exception as exc:
                logger.exception("Simulator tick error: %s", exc)

            # Drift-compensated wait so deliveries stay at or under the target interval
            elapsed = time.monotonic() - tick_start
            wait_seconds = max(0.05, interval - elapsed)
            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=wait_seconds)
            except asyncio.TimeoutError:
                pass

        if redis_client is not None:
            try:
                await redis_client.aclose()
            except Exception:
                pass

    async def stop(self) -> None:
        self._stop_event.set()
        self._running = False
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None
        for task in list(self._bg_tasks):
            task.cancel()


simulator_runner = MatchSimulatorRunner()
