"""REST endpoints for matches, balls, predictions, leaderboard, chat, AI Q&A, and admin simulate."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_admin
from app.core.database import get_db
from app.models.match import Match
from app.models.user import User
from app.services.ai_service import answer_match_question
from app.services.chat_service import ask_rate_limiter, list_chat_messages, post_chat_message
from app.services.prediction_service import (
    create_prediction,
    get_leaderboard,
    get_user_predictions,
)
from app.services.stats_service import build_match_detail, build_match_summary, get_balls_since
from app.simulator.runner import simulator_runner
from app.websocket.manager import ws_manager

router = APIRouter(tags=["matches"])


class PredictionRequest(BaseModel):
    innings: int = Field(ge=1, le=2)
    over: int = Field(ge=1, le=50)
    bucket: str


class ChatRequest(BaseModel):
    text: str = Field(min_length=1, max_length=300)


class AskRequest(BaseModel):
    question: str = Field(min_length=2, max_length=400)


@router.get("/api/matches")
async def list_matches(db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    stmt = select(Match).order_by(Match.is_demo.desc(), Match.created_at.asc())
    matches = list((await db.execute(stmt)).scalars().all())
    summaries = [await build_match_summary(db, m) for m in matches]
    return {"matches": summaries}


@router.get("/api/matches/{match_id}")
async def get_match_detail(match_id: str, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    match = await db.get(Match, match_id)
    if match is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found.")
    return await build_match_detail(db, match)


@router.get("/api/matches/{match_id}/balls")
async def get_match_balls(
    match_id: str,
    since: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    match = await db.get(Match, match_id)
    if match is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found.")
    balls = await get_balls_since(db, match_id, since=since)
    return {"balls": balls}


@router.post("/api/matches/{match_id}/predictions", status_code=status.HTTP_201_CREATED)
async def submit_prediction(
    match_id: str,
    payload: PredictionRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    prediction = await create_prediction(
        db,
        match_id=match_id,
        user=current_user,
        innings_number=payload.innings,
        over_number=payload.over,
        bucket=payload.bucket,
    )
    return {"prediction": prediction}


@router.get("/api/matches/{match_id}/predictions/me")
async def my_predictions(
    match_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    preds = await get_user_predictions(db, match_id=match_id, user_id=current_user.id)
    return {"predictions": preds}


@router.get("/api/matches/{match_id}/leaderboard")
async def match_leaderboard(match_id: str, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    match = await db.get(Match, match_id)
    if match is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found.")
    rows = await get_leaderboard(db, match_id)
    return {"match_id": match_id, "leaderboard": rows}


@router.get("/api/matches/{match_id}/chat")
async def get_chat_history(
    match_id: str,
    limit: int = Query(default=50, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    match = await db.get(Match, match_id)
    if match is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found.")
    messages = await list_chat_messages(db, match_id, limit=limit)
    return {"messages": messages}


@router.post("/api/matches/{match_id}/chat", status_code=status.HTTP_201_CREATED)
async def send_chat(
    match_id: str,
    payload: ChatRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    msg = await post_chat_message(db, match_id=match_id, user=current_user, raw_text=payload.text)
    await ws_manager.broadcast(match_id, msg)
    return {"message": msg}


@router.post("/api/matches/{match_id}/ask")
async def ask_match(
    match_id: str,
    payload: AskRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    match = await db.get(Match, match_id)
    if match is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found.")
    client_key = request.client.host if request.client else "unknown"
    if not await ask_rate_limiter.check_and_record(f"ask:{match_id}:{client_key}"):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many questions. Please wait a moment and try again.",
        )
    answer = await answer_match_question(db, match=match, question=payload.question)
    return {"answer": answer}


@router.post("/api/matches/{match_id}/simulate")
async def simulate_delivery(
    match_id: str,
    _admin: User = Depends(require_admin),
) -> dict[str, Any]:
    ball_event = await simulator_runner.advance_one_ball(match_id)
    return {"ball": ball_event}


@router.get("/api/admin/status")
async def admin_status(
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    matches = list((await db.execute(select(Match))).scalars().all())
    return {
        "simulator_running": simulator_runner.is_running,
        "last_tick_at": simulator_runner.last_tick_at,
        "total_ws_connections": ws_manager.connection_count(),
        "matches": [
            {
                "id": m.id,
                "title": m.title,
                "status": m.status,
                "last_seq": m.last_seq,
                "ws_connections": ws_manager.connection_count(m.id),
            }
            for m in matches
        ],
    }
