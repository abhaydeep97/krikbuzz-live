"""Deterministic cricket statistics, scorecard, and ball serialization service."""

from __future__ import annotations

from collections import defaultdict
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ball import Ball, InningsSummary
from app.models.match import Innings, Match, MatchCycle, Player
from app.simulator.engine import (
    TEAM_A_NAME,
    TEAM_A_SHORT,
    TEAM_B_NAME,
    TEAM_B_SHORT,
    compute_required_run_rate,
    compute_run_rate,
    format_overs,
)


def team_short_name(team_name: str) -> str:
    if team_name == TEAM_A_NAME:
        return TEAM_A_SHORT
    if team_name == TEAM_B_NAME:
        return TEAM_B_SHORT
    words = [w[0].upper() for w in team_name.split() if w]
    return "".join(words[:3]) or team_name[:3].upper()


def serialize_ball_event(
    ball: Ball,
    player_map: dict[str, Player],
    *,
    innings_runs: int | None = None,
    innings_wickets: int | None = None,
    innings_legal_balls: int | None = None,
    overs_limit: int = 20,
    target_runs: int | None = None,
) -> dict[str, Any]:
    striker = player_map.get(ball.striker_id)
    non_striker = player_map.get(ball.non_striker_id)
    bowler = player_map.get(ball.bowler_id)
    dismissed = player_map.get(ball.dismissed_player_id) if ball.dismissed_player_id else None

    payload: dict[str, Any] = {
        "type": "ball",
        "id": ball.id,
        "seq": ball.seq,
        "match_id": ball.match_id,
        "match_cycle_id": ball.match_cycle_id,
        "innings_id": ball.innings_id,
        "innings": ball.innings_number,
        "innings_number": ball.innings_number,
        "over_number": ball.over_number,
        "ball_in_over": ball.ball_in_over,
        "display_over": ball.display_over,
        "striker_id": ball.striker_id,
        "striker_name": striker.name if striker else "Batter",
        "non_striker_id": ball.non_striker_id,
        "non_striker_name": non_striker.name if non_striker else "Batter",
        "bowler_id": ball.bowler_id,
        "bowler_name": bowler.name if bowler else "Bowler",
        "batter_runs": ball.batter_runs,
        "extra_runs": ball.extra_runs,
        "total_runs": ball.total_runs,
        "extra_type": ball.extra_type,
        "is_legal": ball.is_legal,
        "is_wicket": ball.is_wicket,
        "wicket_type": ball.wicket_type,
        "dismissed_player_id": ball.dismissed_player_id,
        "dismissed_player_name": dismissed.name if dismissed else None,
        "event_code": ball.event_code,
        "commentary": ball.commentary,
        "commentary_source": ball.commentary_source,
        "over_completed": ball.over_completed,
        "innings_completed": ball.innings_completed,
        "match_completed": ball.match_completed,
        "created_at": ball.created_at.isoformat(),
    }

    if innings_runs is not None and innings_wickets is not None and innings_legal_balls is not None:
        payload["score"] = innings_runs
        payload["wickets"] = innings_wickets
        payload["legal_balls"] = innings_legal_balls
        payload["overs"] = format_overs(innings_legal_balls)
        payload["crr"] = compute_run_rate(innings_runs, innings_legal_balls)
        payload["target"] = target_runs
        payload["rrr"] = compute_required_run_rate(
            target_runs, innings_runs, innings_legal_balls, overs_limit
        )

    return payload


async def load_players_map(session: AsyncSession, match_id: str) -> dict[str, Player]:
    result = await session.execute(select(Player).where(Player.match_id == match_id))
    return {p.id: p for p in result.scalars().all()}


async def get_balls_since(session: AsyncSession, match_id: str, since: int = 0) -> list[dict[str, Any]]:
    player_map = await load_players_map(session, match_id)
    stmt = (
        select(Ball)
        .where(Ball.match_id == match_id, Ball.seq > max(0, since))
        .order_by(Ball.seq.asc())
    )
    balls = list((await session.execute(stmt)).scalars().all())
    return [serialize_ball_event(b, player_map) for b in balls]


def _compute_innings_scorecard(
    innings: Innings,
    balls: list[Ball],
    players: list[Player],
    overs_limit: int,
    sim_state: dict[str, Any] | None,
) -> dict[str, Any]:
    batting_players = sorted(
        [p for p in players if p.team_name == innings.batting_team],
        key=lambda p: p.batting_order,
    )
    bowling_players = sorted(
        [p for p in players if p.team_name == innings.bowling_team],
        key=lambda p: p.batting_order,
    )
    player_by_id = {p.id: p for p in players}

    bat_stats: dict[str, dict[str, Any]] = {}
    for p in batting_players:
        bat_stats[p.id] = {
            "player_id": p.id,
            "name": p.name,
            "role": p.role,
            "batting_order": p.batting_order,
            "runs": 0,
            "balls": 0,
            "fours": 0,
            "sixes": 0,
            "strike_rate": 0.0,
            "dismissal_status": "yet to bat",
            "is_out": False,
            "is_batting": False,
            "is_striker": False,
            "is_non_striker": False,
            "has_batted": False,
        }

    bowl_stats: dict[str, dict[str, Any]] = {}
    for p in bowling_players:
        bowl_stats[p.id] = {
            "player_id": p.id,
            "name": p.name,
            "legal_balls": 0,
            "overs": "0.0",
            "maidens": 0,
            "runs": 0,
            "wickets": 0,
            "economy": 0.0,
            "is_current_bowler": False,
        }

    over_runs_map: dict[int, int] = defaultdict(int)
    over_wickets_map: dict[int, int] = defaultdict(int)
    over_bowler_runs: dict[tuple[str, int], int] = defaultdict(int)
    over_bowler_legal: dict[tuple[str, int], int] = defaultdict(int)
    fall_of_wickets: list[dict[str, Any]] = []

    running_runs = 0
    running_wickets = 0
    running_legal = 0

    for b in balls:
        running_runs += b.total_runs
        if b.is_legal:
            running_legal += 1
        over_runs_map[b.over_number] += b.total_runs

        bs = bat_stats.get(b.striker_id)
        if bs is not None:
            bs["has_batted"] = True
            bs["runs"] += b.batter_runs
            if b.extra_type != "wide":
                bs["balls"] += 1
            if b.batter_runs == 4:
                bs["fours"] += 1
            elif b.batter_runs == 6:
                bs["sixes"] += 1

        ns = bat_stats.get(b.non_striker_id)
        if ns is not None:
            ns["has_batted"] = True

        bw = bowl_stats.get(b.bowler_id)
        if bw is not None:
            bw["runs"] += b.total_runs
            over_bowler_runs[(b.bowler_id, b.over_number)] += b.total_runs
            if b.is_legal:
                bw["legal_balls"] += 1
                over_bowler_legal[(b.bowler_id, b.over_number)] += 1
            if b.is_wicket and b.wicket_type != "run_out":
                bw["wickets"] += 1

        if b.is_wicket:
            running_wickets += 1
            over_wickets_map[b.over_number] += 1
            dismissed_id = b.dismissed_player_id or b.striker_id
            ds = bat_stats.get(dismissed_id)
            bowler_name = player_by_id[b.bowler_id].name if b.bowler_id in player_by_id else "Bowler"
            wlabel = (b.wicket_type or "out").replace("_", " ")
            if ds is not None:
                ds["is_out"] = True
                ds["has_batted"] = True
                ds["dismissal_status"] = (
                    "run out" if b.wicket_type == "run_out" else f"{wlabel} b {bowler_name}"
                )
            fall_of_wickets.append(
                {
                    "wicket_number": running_wickets,
                    "score": running_runs,
                    "overs": format_overs(running_legal),
                    "batter_name": ds["name"] if ds else "Batter",
                }
            )

    # Calculate maidens
    for (bowler_id, over_no), legal_cnt in over_bowler_legal.items():
        if legal_cnt == 6 and over_bowler_runs.get((bowler_id, over_no), 0) == 0:
            if bowler_id in bowl_stats:
                bowl_stats[bowler_id]["maidens"] += 1

    # Active striker/non-striker/bowler flags
    is_live_innings = innings.status == "live" and sim_state is not None and sim_state.get("innings_number") == innings.innings_number
    striker_id = sim_state.get("striker_id") if is_live_innings else None
    non_striker_id = sim_state.get("non_striker_id") if is_live_innings else None
    bowler_id_curr = sim_state.get("bowler_id") if is_live_innings else None

    batting_rows = []
    yet_to_bat = []
    for row in bat_stats.values():
        if row["balls"] > 0:
            row["strike_rate"] = round((row["runs"] * 100.0) / row["balls"], 2)
        if row["player_id"] == striker_id and not row["is_out"]:
            row["is_striker"] = True
            row["is_batting"] = True
            row["has_batted"] = True
            row["dismissal_status"] = "not out"
        elif row["player_id"] == non_striker_id and not row["is_out"]:
            row["is_non_striker"] = True
            row["is_batting"] = True
            row["has_batted"] = True
            row["dismissal_status"] = "not out"
        elif row["has_batted"] and not row["is_out"]:
            row["dismissal_status"] = "not out"

        if row["has_batted"]:
            batting_rows.append(row)
        else:
            yet_to_bat.append({"player_id": row["player_id"], "name": row["name"], "role": row["role"]})

    bowling_rows = []
    for row in bowl_stats.values():
        if row["legal_balls"] == 0 and row["runs"] == 0 and row["player_id"] != bowler_id_curr:
            continue
        row["overs"] = format_overs(row["legal_balls"])
        row["economy"] = compute_run_rate(row["runs"], row["legal_balls"])
        if row["player_id"] == bowler_id_curr:
            row["is_current_bowler"] = True
        bowling_rows.append(row)

    # Current partnership (runs & balls since last wicket)
    partnership_runs = 0
    partnership_balls = 0
    for b in reversed(balls):
        if b.is_wicket:
            break
        partnership_runs += b.total_runs
        if b.is_legal:
            partnership_balls += 1

    # Over-by-over progression
    over_progression = []
    cum = 0
    for over_no in sorted(over_runs_map.keys()):
        r = over_runs_map[over_no]
        cum += r
        over_progression.append(
            {
                "over": over_no,
                "runs": r,
                "cumulative_runs": cum,
                "wickets": over_wickets_map.get(over_no, 0),
            }
        )

    runs_needed = None
    balls_remaining = None
    if innings.target_runs is not None:
        runs_needed = max(0, innings.target_runs - innings.runs)
        balls_remaining = max(0, overs_limit * 6 - innings.legal_balls)

    return {
        "innings_id": innings.id,
        "innings_number": innings.innings_number,
        "batting_team": innings.batting_team,
        "batting_team_short": team_short_name(innings.batting_team),
        "bowling_team": innings.bowling_team,
        "bowling_team_short": team_short_name(innings.bowling_team),
        "runs": innings.runs,
        "wickets": innings.wickets,
        "legal_balls": innings.legal_balls,
        "overs": format_overs(innings.legal_balls),
        "extras": innings.extras,
        "wides": innings.wides,
        "no_balls": innings.no_balls,
        "target_runs": innings.target_runs,
        "runs_needed": runs_needed,
        "balls_remaining": balls_remaining,
        "crr": compute_run_rate(innings.runs, innings.legal_balls),
        "rrr": compute_required_run_rate(
            innings.target_runs, innings.runs, innings.legal_balls, overs_limit
        ),
        "status": innings.status,
        "batting": batting_rows,
        "bowling": bowling_rows,
        "yet_to_bat": yet_to_bat,
        "fall_of_wickets": fall_of_wickets,
        "partnership": {"runs": partnership_runs, "balls": partnership_balls},
        "over_progression": over_progression,
    }


async def build_match_summary(session: AsyncSession, match: Match) -> dict[str, Any]:
    cycle = None
    if match.current_cycle_id:
        cycle = await session.get(MatchCycle, match.current_cycle_id)

    innings_list: list[Innings] = []
    recent_balls_serialized: list[dict[str, Any]] = []
    if cycle:
        res_i = await session.execute(
            select(Innings)
            .where(Innings.match_cycle_id == cycle.id)
            .order_by(Innings.innings_number.asc())
        )
        innings_list = list(res_i.scalars().all())
        player_map = await load_players_map(session, match.id)
        res_b = await session.execute(
            select(Ball)
            .where(Ball.match_cycle_id == cycle.id)
            .order_by(Ball.seq.desc())
            .limit(6)
        )
        recent = list(reversed(list(res_b.scalars().all())))
        recent_balls_serialized = [serialize_ball_event(b, player_map) for b in recent]

    current_innings = next(
        (i for i in innings_list if i.innings_number == match.current_innings_no),
        innings_list[-1] if innings_list else None,
    )

    return {
        "id": match.id,
        "title": match.title,
        "team_a": match.team_a,
        "team_a_short": team_short_name(match.team_a),
        "team_b": match.team_b,
        "team_b_short": team_short_name(match.team_b),
        "overs_limit": match.overs_limit,
        "is_demo": match.is_demo,
        "status": match.status,
        "last_seq": match.last_seq,
        "current_cycle_id": match.current_cycle_id,
        "cycle_number": cycle.cycle_number if cycle else None,
        "current_innings_no": match.current_innings_no,
        "target_runs": current_innings.target_runs if current_innings else None,
        "result_summary": cycle.result_summary if cycle else None,
        "score": current_innings.runs if current_innings else 0,
        "wickets": current_innings.wickets if current_innings else 0,
        "legal_balls": current_innings.legal_balls if current_innings else 0,
        "overs": format_overs(current_innings.legal_balls) if current_innings else "0.0",
        "crr": (
            compute_run_rate(current_innings.runs, current_innings.legal_balls)
            if current_innings
            else 0.0
        ),
        "rrr": (
            compute_required_run_rate(
                current_innings.target_runs,
                current_innings.runs,
                current_innings.legal_balls,
                match.overs_limit,
            )
            if current_innings
            else None
        ),
        "batting_team": current_innings.batting_team if current_innings else match.team_a,
        "bowling_team": current_innings.bowling_team if current_innings else match.team_b,
        "innings_summaries_short": [
            {
                "innings_number": inn.innings_number,
                "batting_team": inn.batting_team,
                "batting_team_short": team_short_name(inn.batting_team),
                "runs": inn.runs,
                "wickets": inn.wickets,
                "overs": format_overs(inn.legal_balls),
                "status": inn.status,
            }
            for inn in innings_list
        ],
        "recent_balls": recent_balls_serialized,
        "updated_at": match.updated_at.isoformat(),
    }


async def build_match_detail(session: AsyncSession, match: Match) -> dict[str, Any]:
    summary = await build_match_summary(session, match)
    cycle = await session.get(MatchCycle, match.current_cycle_id) if match.current_cycle_id else None
    if not cycle:
        return {**summary, "innings": [], "ai_innings_summaries": [], "next_predictable_over": None}

    players = list(
        (await session.execute(select(Player).where(Player.match_id == match.id)))
        .scalars()
        .all()
    )
    innings_list = list(
        (
            await session.execute(
                select(Innings)
                .where(Innings.match_cycle_id == cycle.id)
                .order_by(Innings.innings_number.asc())
            )
        )
        .scalars()
        .all()
    )
    all_balls = list(
        (
            await session.execute(
                select(Ball)
                .where(Ball.match_cycle_id == cycle.id)
                .order_by(Ball.seq.asc())
            )
        )
        .scalars()
        .all()
    )
    ai_summaries = list(
        (
            await session.execute(
                select(InningsSummary)
                .where(InningsSummary.match_cycle_id == cycle.id)
                .order_by(InningsSummary.innings_number.asc())
            )
        )
        .scalars()
        .all()
    )

    balls_by_innings: dict[int, list[Ball]] = defaultdict(list)
    started_overs_by_innings: dict[int, set[int]] = defaultdict(set)
    for b in all_balls:
        balls_by_innings[b.innings_number].append(b)
        started_overs_by_innings[b.innings_number].add(b.over_number)

    scorecards = [
        _compute_innings_scorecard(
            inn,
            balls_by_innings.get(inn.innings_number, []),
            players,
            match.overs_limit,
            cycle.sim_state_json,
        )
        for inn in innings_list
    ]

    # Determine next unlocked over in current live innings
    next_predictable_over: dict[str, int] | None = None
    live_innings = next((i for i in innings_list if i.status == "live"), None)
    if live_innings:
        started = started_overs_by_innings.get(live_innings.innings_number, set())
        current_over = (live_innings.legal_balls // 6) + 1
        candidate = current_over
        while candidate <= match.overs_limit and candidate in started:
            candidate += 1
        if candidate <= match.overs_limit:
            next_predictable_over = {
                "innings": live_innings.innings_number,
                "over": candidate,
            }

    return {
        **summary,
        "innings": scorecards,
        "ai_innings_summaries": [
            {
                "innings_number": s.innings_number,
                "summary_text": s.summary_text,
                "highlights": s.highlights,
                "source": s.source,
                "created_at": s.created_at.isoformat(),
            }
            for s in ai_summaries
        ],
        "next_predictable_over": next_predictable_over,
        "started_overs": {
            str(k): sorted(v) for k, v in started_overs_by_innings.items()
        },
    }
