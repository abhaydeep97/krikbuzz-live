"""Native FastAPI WebSocket endpoint with race-condition-safe replay."""

from __future__ import annotations

import logging

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect

from app.core.database import AsyncSessionLocal
from app.services.stats_service import get_balls_since
from app.websocket.manager import ws_manager

logger = logging.getLogger(__name__)

router = APIRouter(tags=["websocket"])


@router.websocket("/ws")
async def match_websocket(
    websocket: WebSocket,
    match_id: str = Query(default="demo", alias="matchId"),
    since: int = Query(default=0, ge=0),
) -> None:
    """Subscribe to live match updates with exact historical replay for missed sequence numbers."""
    client = await ws_manager.register(websocket, match_id=match_id, since=since)
    try:
        async with AsyncSessionLocal() as session:
            historical = await get_balls_since(session, match_id=match_id, since=since)
        await ws_manager.flush_replay_and_go_live(client, historical)

        # Keep socket open and handle client heartbeats ("ping" -> "pong") via send queue
        # so pong frames never race with concurrent broadcasts on the same socket.
        while not client.closed:
            message = await websocket.receive_text()
            if message == "ping":
                try:
                    client.send_queue.put_nowait({"type": "pong"})
                except Exception:
                    pass
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.debug("WebSocket error on match %s: %s", match_id, exc)
    finally:
        await ws_manager.disconnect(client)
