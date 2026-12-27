"""Over prediction locking, atomic scoring, incomplete-over void policy, and leaderboard."""

from __future__ import annotations

from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import case, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import utcnow
from app.models.ball import Ball
from app.models.match import Match, MatchCycle
from app.models.prediction import ALLOWED_BUCKETS, Prediction
from app.models.user import User

BUCKET_ORDER = {"0-5": 0, "6-10": 1, "11+": 2}


def bucket_for_runs(total_runs: int) -> str:
    if total_runs <= 5:
        return "0-5"
    if total_runs <= 10:
        return "6-10"
    return "11+"


def calculate_points(predicted_bucket: str, actual_runs: int) -> tuple[int, bool]:
    actual_bucket = bucket_for_runs(actual_runs)
    diff = abs(BUCKET_ORDER[predicted_bucket] - BUCKET_ORDER[actual_bucket])
    if diff == 0:
        return (10, True)
    if diff == 1:
        return (3, False)
    return (0, False)


async def create_prediction(
    session: AsyncSession,
    *,
    match_id: str,
    user: User,
    innings_number: int,
    over_number: int,
    bucket: str,
) -> dict[str, Any]:
    if bucket not in ALLOWED_BUCKETS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid bucket. Allowed values: '0-5', '6-10', '11+'.",
        )

    match = await session.get(Match, match_id)
    if match is None or not match.current_cycle_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found.")

    if over_number < 1 or over_number > match.overs_limit:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Over must be between 1 and {match.overs_limit}.",
        )

    if innings_number not in (1, 2):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Innings must be 1 or 2.",
        )

    cycle = await session.get(MatchCycle, match.current_cycle_id)
    if cycle is None or cycle.status != "live":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Predictions are closed because no live cycle is active.",
        )

    if innings_number < cycle.current_innings_no:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot predict an innings that has already completed.",
        )

    # Lock rule: rejected the instant ANY delivery (including wide/no-ball) exists for that over.
    existing_ball_stmt = select(Ball.id).where(
        Ball.match_cycle_id == cycle.id,
        Ball.innings_number == innings_number,
        Ball.over_number == over_number,
    ).limit(1)
    if (await session.execute(existing_ball_stmt)).scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Predictions for innings {innings_number}, over {over_number} are locked.",
        )

    # Duplicate check before insert for friendly message.
    dup_stmt = select(Prediction.id).where(
        Prediction.user_id == user.id,
        Prediction.match_cycle_id == cycle.id,
        Prediction.innings_number == innings_number,
        Prediction.over_number == over_number,
    ).limit(1)
    if (await session.execute(dup_stmt)).scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"You already predicted innings {innings_number}, over {over_number}.",
        )

    pred = Prediction(
        user_id=user.id,
        match_id=match_id,
        match_cycle_id=cycle.id,
        innings_number=innings_number,
        over_number=over_number,
        bucket=bucket,
        status="pending",
    )
    session.add(pred)
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Duplicate prediction for innings {innings_number}, over {over_number}.",
        ) from exc

    await session.refresh(pred)
    return serialize_prediction(pred)


def serialize_prediction(pred: Prediction) -> dict[str, Any]:
    return {
        "id": pred.id,
        "match_id": pred.match_id,
        "match_cycle_id": pred.match_cycle_id,
        "innings": pred.innings_number,
        "innings_number": pred.innings_number,
        "over": pred.over_number,
        "over_number": pred.over_number,
        "bucket": pred.bucket,
        "actual_runs": pred.actual_runs,
        "points": pred.points,
        "is_correct": pred.is_correct,
        "status": pred.status,
        "created_at": pred.created_at.isoformat(),
        "scored_at": pred.scored_at.isoformat() if pred.scored_at else None,
    }


async def score_completed_over(
    session: AsyncSession,
    *,
    match_cycle_id: str,
    innings_number: int,
    over_number: int,
) -> int:
    """Atomically score all pending predictions for a completed over exactly once (includes extras)."""
    total_runs_stmt = select(func.coalesce(func.sum(Ball.total_runs), 0)).where(
        Ball.match_cycle_id == match_cycle_id,
        Ball.innings_number == innings_number,
        Ball.over_number == over_number,
    )
    actual_runs = int((await session.execute(total_runs_stmt)).scalar_one())

    pending_stmt = select(Prediction).where(
        Prediction.match_cycle_id == match_cycle_id,
        Prediction.innings_number == innings_number,
        Prediction.over_number == over_number,
        Prediction.status == "pending",
    )
    pending = list((await session.execute(pending_stmt)).scalars().all())
    if not pending:
        return 0

    now = utcnow()
    for pred in pending:
        pts, exact = calculate_points(pred.bucket, actual_runs)
        pred.actual_runs = actual_runs
        pred.points = pts
        pred.is_correct = exact
        pred.status = "scored"
        pred.scored_at = now
    await session.flush()
    return len(pending)


async def void_incomplete_over(
    session: AsyncSession,
    *,
    match_cycle_id: str,
    innings_number: int,
    over_number: int,
) -> int:
    """Void pending predictions for an incomplete final over (all-out or target chased mid-over)."""
    pending_stmt = select(Prediction).where(
        Prediction.match_cycle_id == match_cycle_id,
        Prediction.innings_number == innings_number,
        Prediction.over_number == over_number,
        Prediction.status == "pending",
    )
    pending = list((await session.execute(pending_stmt)).scalars().all())
    if not pending:
        return 0

    now = utcnow()
    for pred in pending:
        pred.status = "void"
        pred.points = 0
        pred.is_correct = False
        pred.scored_at = now
    await session.flush()
    return len(pending)


async def get_user_predictions(
    session: AsyncSession,
    *,
    match_id: str,
    user_id: str,
) -> list[dict[str, Any]]:
    match = await session.get(Match, match_id)
    if not match or not match.current_cycle_id:
        return []
    stmt = (
        select(Prediction)
        .where(
            Prediction.match_id == match_id,
            Prediction.match_cycle_id == match.current_cycle_id,
            Prediction.user_id == user_id,
        )
        .order_by(Prediction.innings_number.desc(), Prediction.over_number.desc())
    )
    return [serialize_prediction(p) for p in (await session.execute(stmt)).scalars().all()]


async def get_leaderboard(session: AsyncSession, match_id: str) -> list[dict[str, Any]]:
    """Aggregate scored predictions across the match sorted by points, then correct predictions."""
    stmt = (
        select(
            User.id.label("user_id"),
            User.name.label("username"),
            func.coalesce(func.sum(Prediction.points), 0).label("total_points"),
            func.coalesce(
                func.sum(case((Prediction.is_correct.is_(True), 1), else_=0)), 0
            ).label("correct_predictions"),
            func.count(Prediction.id).label("total_predictions"),
        )
        .join(Prediction, Prediction.user_id == User.id)
        .where(Prediction.match_id == match_id, Prediction.status == "scored")
        .group_by(User.id, User.name)
        .order_by(
            func.coalesce(func.sum(Prediction.points), 0).desc(),
            func.coalesce(
                func.sum(case((Prediction.is_correct.is_(True), 1), else_=0)), 0
            ).desc(),
            User.name.asc(),
        )
    )
    rows = (await session.execute(stmt)).all()
    return [
        {
            "rank": idx,
            "user_id": row.user_id,
            "username": row.username,
            "total_points": int(row.total_points or 0),
            "correct_predictions": int(row.correct_predictions or 0),
            "total_predictions": int(row.total_predictions or 0),
        }
        for idx, row in enumerate(rows, start=1)
    ]
