"""Pure Python T20 Cricket Scoring Engine & Match Simulator.

Strictly decoupled from FastAPI, SQLAlchemy, and WebSockets so all cricket
rules (strike rotation, legal deliveries, wides, no-balls, run rate, target,
innings/match completion, restart serialization) can be unit-tested cleanly.
"""

from __future__ import annotations

import random
from dataclasses import asdict, dataclass, field
from typing import Any

TEAM_A_NAME = "Mumbai Blazers"
TEAM_A_SHORT = "MBL"
TEAM_B_NAME = "Bengaluru Strikers"
TEAM_B_SHORT = "BST"

TEAM_A_SQUAD: list[tuple[str, str]] = [
    ("Rohan Deshmukh", "batter"),
    ("Aarav Kulkarni", "batter"),
    ("Kabir Sharma", "batter"),
    ("Vikram Iyer", "wicketkeeper"),
    ("Devendra Patel", "allrounder"),
    ("Samarth Nair", "allrounder"),
    ("Arjun Rao", "allrounder"),
    ("Pranav Joshi", "bowler"),
    ("Nikhil Sawant", "bowler"),
    ("Siddharth Menon", "bowler"),
    ("Karan Verma", "bowler"),
]

TEAM_B_SQUAD: list[tuple[str, str]] = [
    ("Ishaan Reddy", "batter"),
    ("Manav Shetty", "batter"),
    ("Dhruv Bhat", "batter"),
    ("Ritesh Gowda", "wicketkeeper"),
    ("Aditya Hegde", "allrounder"),
    ("Harshil Jain", "allrounder"),
    ("Tarun Pillai", "allrounder"),
    ("Varun Krishnan", "bowler"),
    ("Akash Murthy", "bowler"),
    ("Raghav Sinha", "bowler"),
    ("Deepak Tiwari", "bowler"),
]

WICKET_TYPES = ("caught", "bowled", "lbw", "run_out")


def format_overs(legal_balls: int) -> str:
    """Convert legal delivery count to cricket overs notation (e.g., 7 -> '1.1')."""
    if legal_balls < 0:
        return "0.0"
    return f"{legal_balls // 6}.{legal_balls % 6}"


def compute_run_rate(runs: int, legal_balls: int) -> float:
    """Compute run rate per over from exact legal balls."""
    if legal_balls <= 0:
        return 0.0
    return round((runs * 6.0) / legal_balls, 2)


def compute_required_run_rate(target_runs: int | None, runs: int, legal_balls: int, overs_limit: int) -> float | None:
    """Compute required run rate in the chase; returns None if not chasing or finished."""
    if target_runs is None:
        return None
    runs_needed = target_runs - runs
    if runs_needed <= 0:
        return 0.0
    remaining_balls = overs_limit * 6 - legal_balls
    if remaining_balls <= 0:
        return None
    return round((runs_needed * 6.0) / remaining_balls, 2)


@dataclass
class SimState:
    """Serializable snapshot of the live innings state for exact restart recovery."""

    overs_limit: int = 20
    innings_number: int = 1
    batting_team: str = TEAM_A_NAME
    bowling_team: str = TEAM_B_NAME
    runs: int = 0
    wickets: int = 0
    legal_balls: int = 0
    extras: int = 0
    wides: int = 0
    no_balls: int = 0
    target_runs: int | None = None

    # Player IDs (UUID strings matching players table)
    batting_order_ids: list[str] = field(default_factory=list)
    bowling_order_ids: list[str] = field(default_factory=list)
    next_batter_index: int = 2
    striker_id: str = ""
    non_striker_id: str = ""
    bowler_id: str = ""
    last_bowler_id: str | None = None
    bowler_index: int = 0
    balls_in_current_over_all: int = 0  # includes wides/no-balls for UI ball numbering

    innings_1_runs: int | None = None
    innings_1_team: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "SimState":
        return cls(**data)


@dataclass
class SimBallOutcome:
    innings_number: int
    over_number: int  # 1-indexed (over 1 = balls 0.1..0.6)
    ball_in_over: int  # sequential delivery index in this over
    display_over: str  # e.g., "0.1", "0.6", "1.1"
    striker_id: str
    non_striker_id: str
    bowler_id: str
    batter_runs: int
    extra_runs: int
    total_runs: int
    extra_type: str  # "none" | "wide" | "no_ball"
    is_legal: bool
    is_wicket: bool
    wicket_type: str | None
    dismissed_player_id: str | None
    event_code: str
    over_completed: bool
    innings_completed: bool
    match_completed: bool
    winner: str | None
    result_summary: str | None


def init_innings_state(
    *,
    innings_number: int,
    batting_team: str,
    bowling_team: str,
    batting_order_ids: list[str],
    bowling_order_ids: list[str],
    overs_limit: int = 20,
    target_runs: int | None = None,
    innings_1_runs: int | None = None,
    innings_1_team: str | None = None,
) -> SimState:
    return SimState(
        overs_limit=overs_limit,
        innings_number=innings_number,
        batting_team=batting_team,
        bowling_team=bowling_team,
        target_runs=target_runs,
        batting_order_ids=list(batting_order_ids),
        bowling_order_ids=list(bowling_order_ids),
        next_batter_index=2,
        striker_id=batting_order_ids[0],
        non_striker_id=batting_order_ids[1],
        bowler_id=bowling_order_ids[0],
        last_bowler_id=None,
        bowler_index=0,
        balls_in_current_over_all=0,
        innings_1_runs=innings_1_runs,
        innings_1_team=innings_1_team,
    )


def _pick_next_bowler(state: SimState) -> str:
    """Rotate bowlers without allowing the same bowler to bowl consecutive overs."""
    pool = state.bowling_order_ids
    if len(pool) <= 1:
        return pool[0]
    for _ in range(len(pool)):
        state.bowler_index = (state.bowler_index + 1) % len(pool)
        candidate = pool[state.bowler_index]
        if candidate != state.last_bowler_id:
            return candidate
    return pool[0]


def _roll_delivery(rng: random.Random) -> tuple[str, int, int, bool, bool, str | None, str]:
    """Return (extra_type, batter_runs, extra_runs, is_legal, is_wicket, wicket_type, event_code)."""
    roll = rng.random()
    if roll < 0.30:
        return ("none", 0, 0, True, False, None, "0")
    if roll < 0.58:
        return ("none", 1, 0, True, False, None, "1")
    if roll < 0.68:
        return ("none", 2, 0, True, False, None, "2")
    if roll < 0.70:
        return ("none", 3, 0, True, False, None, "3")
    if roll < 0.82:
        return ("none", 4, 0, True, False, None, "4")
    if roll < 0.88:
        return ("none", 6, 0, True, False, None, "6")
    if roll < 0.935:
        wtype = rng.choice(WICKET_TYPES)
        return ("none", 0, 0, True, True, wtype, "W")
    if roll < 0.975:
        return ("wide", 0, 1, False, False, None, "WD")
    # No-ball with occasional batter runs (0, 1, or 4)
    nb_batter = rng.choices([0, 1, 4], weights=[0.55, 0.30, 0.15])[0]
    code = "NB" if nb_batter == 0 else f"NB+{nb_batter}"
    return ("no_ball", nb_batter, 1, False, False, None, code)


def apply_delivery(
    state: SimState,
    *,
    extra_type: str,
    batter_runs: int,
    extra_runs: int,
    is_legal: bool,
    is_wicket: bool,
    wicket_type: str | None,
    event_code: str,
) -> SimBallOutcome:
    """Apply a single delivery to SimState in place and return its structured outcome.

    Separated from RNG so unit tests can verify exact cricket rules deterministically.
    """
    over_number = (state.legal_balls // 6) + 1
    striker_before = state.striker_id
    non_striker_before = state.non_striker_id
    bowler_before = state.bowler_id

    total_runs = batter_runs + extra_runs
    state.runs += total_runs
    state.extras += extra_runs
    if extra_type == "wide":
        state.wides += 1
    elif extra_type == "no_ball":
        state.no_balls += 1

    state.balls_in_current_over_all += 1
    ball_in_over = state.balls_in_current_over_all

    if is_legal:
        state.legal_balls += 1
        legal_in_over = state.legal_balls % 6
        if legal_in_over == 0:
            display_over = f"{(state.legal_balls // 6) - 1}.6"
        else:
            display_over = f"{state.legal_balls // 6}.{legal_in_over}"
    else:
        legal_in_over = state.legal_balls % 6
        display_over = f"{state.legal_balls // 6}.{legal_in_over}*"

    dismissed_player_id: str | None = None
    if is_wicket:
        state.wickets += 1
        dismissed_player_id = striker_before

    # Strike rotation on odd batter runs
    if not is_wicket and batter_runs % 2 == 1:
        state.striker_id, state.non_striker_id = state.non_striker_id, state.striker_id

    # Bring in next batter on wicket (if wickets < 10)
    if is_wicket and state.wickets < 10 and state.next_batter_index < len(state.batting_order_ids):
        state.striker_id = state.batting_order_ids[state.next_batter_index]
        state.next_batter_index += 1

    over_completed = is_legal and state.legal_balls > 0 and (state.legal_balls % 6 == 0)

    max_balls = state.overs_limit * 6
    target_chased = (
        state.innings_number == 2
        and state.target_runs is not None
        and state.runs >= state.target_runs
    )
    all_out = state.wickets >= 10
    overs_finished = state.legal_balls >= max_balls

    innings_completed = target_chased or all_out or overs_finished
    match_completed = state.innings_number == 2 and innings_completed

    winner: str | None = None
    result_summary: str | None = None
    if match_completed:
        first_runs = state.innings_1_runs if state.innings_1_runs is not None else ((state.target_runs or 1) - 1)
        first_team = state.innings_1_team or state.bowling_team
        if state.runs > first_runs:
            wkts_left = max(0, 10 - state.wickets)
            winner = state.batting_team
            result_summary = f"{winner} won by {wkts_left} {'wicket' if wkts_left == 1 else 'wickets'}"
        elif state.runs < first_runs:
            margin = first_runs - state.runs
            winner = first_team
            result_summary = f"{winner} won by {margin} {'run' if margin == 1 else 'runs'}"
        else:
            winner = "Tie"
            result_summary = "Match Tied"

    # End-of-over strike swap & bowler change (only if innings continues)
    if over_completed and not innings_completed:
        state.striker_id, state.non_striker_id = state.non_striker_id, state.striker_id
        state.last_bowler_id = state.bowler_id
        state.bowler_id = _pick_next_bowler(state)
        state.balls_in_current_over_all = 0

    return SimBallOutcome(
        innings_number=state.innings_number,
        over_number=over_number,
        ball_in_over=ball_in_over,
        display_over=display_over,
        striker_id=striker_before,
        non_striker_id=non_striker_before,
        bowler_id=bowler_before,
        batter_runs=batter_runs,
        extra_runs=extra_runs,
        total_runs=total_runs,
        extra_type=extra_type,
        is_legal=is_legal,
        is_wicket=is_wicket,
        wicket_type=wicket_type,
        dismissed_player_id=dismissed_player_id,
        event_code=event_code,
        over_completed=over_completed,
        innings_completed=innings_completed,
        match_completed=match_completed,
        winner=winner,
        result_summary=result_summary,
    )


def generate_next_delivery(state: SimState, rng: random.Random | None = None) -> SimBallOutcome:
    """Generate and apply one realistic T20 delivery."""
    generator = rng or random
    extra_type, batter_runs, extra_runs, is_legal, is_wicket, wicket_type, event_code = _roll_delivery(generator)
    return apply_delivery(
        state,
        extra_type=extra_type,
        batter_runs=batter_runs,
        extra_runs=extra_runs,
        is_legal=is_legal,
        is_wicket=is_wicket,
        wicket_type=wicket_type,
        event_code=event_code,
    )


def build_fallback_commentary(
    *,
    display_over: str,
    bowler_name: str,
    striker_name: str,
    batter_runs: int,
    extra_type: str,
    total_runs: int,
    is_wicket: bool,
    wicket_type: str | None,
) -> str:
    """Deterministic, strictly factual single-line commentary with zero hallucination."""
    prefix = f"{display_over} {bowler_name} to {striker_name}:"
    if is_wicket:
        wlabel = (wicket_type or "out").replace("_", " ")
        return f"{prefix} WICKET ({wlabel}). {striker_name} is dismissed."
    if extra_type == "wide":
        return f"{prefix} Wide ball, {total_runs} extra run added."
    if extra_type == "no_ball":
        if batter_runs > 0:
            return f"{prefix} No-ball, {batter_runs} batter {'run' if batter_runs == 1 else 'runs'} and 1 extra ({total_runs} total)."
        return f"{prefix} No-ball, 1 extra run added."
    if batter_runs == 0:
        return f"{prefix} No run (dot ball)."
    if batter_runs == 4:
        return f"{prefix} FOUR runs scored."
    if batter_runs == 6:
        return f"{prefix} SIX runs scored."
    return f"{prefix} {batter_runs} {'run' if batter_runs == 1 else 'runs'} taken."
