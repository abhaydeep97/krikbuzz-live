"""Fan chat service with rolling 10s rate limit (Redis/memory), XSS sanitization, and moderation."""

from __future__ import annotations

import asyncio
import html
import logging
import time
from collections import defaultdict, deque
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.chat import ChatMessage
from app.models.match import Match
from app.models.user import User
from app.services.ai_service import ModerationUnavailableError, moderate_chat_message

logger = logging.getLogger(__name__)

RATE_LIMIT_MAX = 5
RATE_LIMIT_WINDOW_SEC = 10.0


class SlidingWindowRateLimiter:
    """Thread-safe in-memory rolling window limiter with optional Redis ZSET backend."""

    def __init__(self, max_events: int = RATE_LIMIT_MAX, window_seconds: float = RATE_LIMIT_WINDOW_SEC) -> None:
        self.max_events = max_events
        self.window_seconds = window_seconds
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self._lock = asyncio.Lock()
        self._redis: Any = None

    async def _get_redis(self) -> Any:
        settings = get_settings()
        if not settings.redis_enabled:
            return None
        if self._redis is None:
            try:
                import redis.asyncio as aioredis

                client = aioredis.from_url(settings.redis_url, decode_responses=True)
                await client.ping()
                self._redis = client
            except Exception as exc:
                logger.warning("Redis unavailable for chat rate limiter, using local memory: %s", exc)
                self._redis = False
        return self._redis if self._redis else None

    async def check_and_record(self, key: str) -> bool:
        """Return True if allowed, False if rate limit exceeded."""
        redis_client = await self._get_redis()
        if redis_client is not None:
            now_ms = int(time.time() * 1000)
            cutoff_ms = now_ms - int(self.window_seconds * 1000)
            rkey = f"krikbuzz:rl:{key}"
            try:
                pipe = redis_client.pipeline()
                pipe.zremrangebyscore(rkey, 0, cutoff_ms)
                pipe.zcard(rkey)
                results = await pipe.execute()
                current_count = int(results[1])
                if current_count >= self.max_events:
                    return False
                await redis_client.zadd(rkey, {f"{now_ms}-{id(pipe)}": now_ms})
                await redis_client.expire(rkey, int(self.window_seconds) + 2)
                return True
            except Exception as exc:
                logger.warning("Redis rate limit failed, falling back to memory: %s", exc)

        async with self._lock:
            now = time.monotonic()
            cutoff = now - self.window_seconds
            bucket = self._buckets[key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= self.max_events:
                return False
            bucket.append(now)
            return True


chat_rate_limiter = SlidingWindowRateLimiter(max_events=RATE_LIMIT_MAX, window_seconds=RATE_LIMIT_WINDOW_SEC)
ask_rate_limiter = SlidingWindowRateLimiter(max_events=10, window_seconds=30.0)


def sanitize_chat_text(raw: str) -> str:
    """Strip control characters, collapse whitespace, and escape HTML to prevent XSS."""
    cleaned = "".join(ch for ch in raw if ch >= " " or ch == "\n").strip()
    cleaned = " ".join(cleaned.split())
    return html.escape(cleaned, quote=True)


def _iso_utc(dt: Any) -> str:
    s = dt.isoformat()
    if dt.tzinfo is None and not s.endswith("Z"):
        return f"{s}Z"
    return s


def serialize_chat_message(msg: ChatMessage) -> dict[str, Any]:
    return {
        "type": "chat",
        "id": msg.id,
        "match_id": msg.match_id,
        "match_cycle_id": msg.match_cycle_id,
        "user_id": msg.user_id,
        "user_name": msg.user_name,
        "text": msg.text,
        "created_at": _iso_utc(msg.created_at),
    }


async def list_chat_messages(session: AsyncSession, match_id: str, limit: int = 50) -> list[dict[str, Any]]:
    clamped = max(1, min(limit, 100))
    stmt = (
        select(ChatMessage)
        .where(ChatMessage.match_id == match_id, ChatMessage.moderation_status == "allowed")
        .order_by(ChatMessage.created_at.desc())
        .limit(clamped)
    )
    rows = list(reversed(list((await session.execute(stmt)).scalars().all())))
    return [serialize_chat_message(r) for r in rows]


async def post_chat_message(
    session: AsyncSession,
    *,
    match_id: str,
    user: User,
    raw_text: str,
) -> dict[str, Any]:
    match = await session.get(Match, match_id)
    if match is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found.")

    sanitized = sanitize_chat_text(raw_text)
    if not sanitized:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Message cannot be empty.",
        )
    if len(raw_text.strip()) > 300:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Message must be 300 characters or fewer.",
        )

    allowed_rate = await chat_rate_limiter.check_and_record(f"chat:{match_id}:{user.id}")
    if not allowed_rate:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded: maximum 5 messages per 10 seconds.",
        )

    try:
        is_allowed, reason = await moderate_chat_message(raw_text)
    except ModerationUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    if not is_allowed:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=reason or "Message blocked by moderation policy.",
        )

    msg = ChatMessage(
        match_id=match_id,
        match_cycle_id=match.current_cycle_id,
        user_id=user.id,
        user_name=user.name,
        text=sanitized,
        moderation_status="allowed",
    )
    session.add(msg)
    await session.commit()
    await session.refresh(msg)
    return serialize_chat_message(msg)
