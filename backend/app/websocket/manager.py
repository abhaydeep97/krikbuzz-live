"""Async WebSocket connection manager with race-condition-safe replay and optional Redis Pub/Sub."""

from __future__ import annotations

import asyncio
import json
import logging
from collections import deque
from dataclasses import dataclass, field
from typing import Any

from fastapi import WebSocket

from app.core.config import get_settings

logger = logging.getLogger(__name__)


@dataclass(eq=False)
class ClientConnection:
    websocket: WebSocket
    match_id: str
    send_queue: asyncio.Queue[dict[str, Any]] = field(
        default_factory=lambda: asyncio.Queue(maxsize=250)
    )
    buffering: bool = True
    replay_buffer: deque[dict[str, Any]] = field(default_factory=lambda: deque(maxlen=500))
    last_sent_seq: int = 0
    sender_task: asyncio.Task[None] | None = None
    closed: bool = False


class ConnectionManager:
    """Manages match-specific WebSocket subscribers with bounded queues so slow clients never block."""

    def __init__(self) -> None:
        self._rooms: dict[str, set[ClientConnection]] = {}
        self._lock = asyncio.Lock()
        self._redis_task: asyncio.Task[None] | None = None
        self._redis_client: Any = None
        self._instance_id = f"inst-{id(self)}"

    def connection_count(self, match_id: str | None = None) -> int:
        if match_id is not None:
            return len(self._rooms.get(match_id, set()))
        return sum(len(clients) for clients in self._rooms.values())

    async def register(self, websocket: WebSocket, match_id: str, since: int) -> ClientConnection:
        """Accept socket and immediately attach in buffering mode before DB replay."""
        await websocket.accept()
        client = ClientConnection(
            websocket=websocket,
            match_id=match_id,
            buffering=True,
            last_sent_seq=max(0, since),
        )
        async with self._lock:
            self._rooms.setdefault(match_id, set()).add(client)
        return client

    async def flush_replay_and_go_live(
        self,
        client: ClientConnection,
        historical_balls: list[dict[str, Any]],
    ) -> None:
        """Flush DB replay balls in order, atomically drain buffered live events, then go live."""
        # 1. Send historical balls strictly ascending (still buffering live broadcasts)
        for event in historical_balls:
            seq = int(event.get("seq", 0))
            if seq <= client.last_sent_seq:
                continue
            await self._safe_direct_send(client, event)
            client.last_sent_seq = seq

        # 2. Atomically move buffered events into send_queue BEFORE flipping buffering=False
        #    so no concurrent live broadcast can overtake or skip a buffered sequence number.
        async with self._lock:
            pending = list(client.replay_buffer)
            client.replay_buffer.clear()
            for event in pending:
                if event.get("type") == "ball":
                    seq = int(event.get("seq", 0))
                    if seq <= client.last_sent_seq:
                        continue
                    client.last_sent_seq = seq
                try:
                    client.send_queue.put_nowait(event)
                except asyncio.QueueFull:
                    client.closed = True
                    break
            client.buffering = False

        # 3. Start dedicated per-client writer task for non-blocking ordered fan-out
        if not client.closed:
            client.sender_task = asyncio.create_task(self._writer_loop(client))

    async def _safe_direct_send(self, client: ClientConnection, event: dict[str, Any]) -> None:
        if client.closed:
            return
        try:
            await asyncio.wait_for(client.websocket.send_json(event), timeout=3.0)
        except Exception:
            client.closed = True

    async def _writer_loop(self, client: ClientConnection) -> None:
        try:
            while not client.closed:
                event = await client.send_queue.get()
                try:
                    await asyncio.wait_for(client.websocket.send_json(event), timeout=3.0)
                except Exception:
                    client.closed = True
                    break
        except asyncio.CancelledError:
            pass
        finally:
            await self.disconnect(client)

    async def disconnect(self, client: ClientConnection) -> None:
        client.closed = True
        async with self._lock:
            room = self._rooms.get(client.match_id)
            if room and client in room:
                room.remove(client)
                if not room:
                    self._rooms.pop(client.match_id, None)
        if client.sender_task and client.sender_task is not asyncio.current_task():
            client.sender_task.cancel()

    async def _fan_out_local(self, match_id: str, event: dict[str, Any]) -> None:
        async with self._lock:
            clients = list(self._rooms.get(match_id, set()))

        for client in clients:
            if client.closed:
                continue
            if client.buffering:
                client.replay_buffer.append(event)
                continue
            if event.get("type") == "ball":
                seq = int(event.get("seq", 0))
                if seq <= client.last_sent_seq:
                    continue
                client.last_sent_seq = seq
            try:
                client.send_queue.put_nowait(event)
            except asyncio.QueueFull:
                # Drop slow client without blocking healthy fans
                logger.warning("Dropping slow WebSocket client on match %s", match_id)
                client.closed = True
                if client.sender_task:
                    client.sender_task.cancel()

    async def broadcast(self, match_id: str, event: dict[str, Any]) -> None:
        """Broadcast to local subscribers and publish to Redis Pub/Sub when enabled."""
        await self._fan_out_local(match_id, event)
        if self._redis_client is not None:
            try:
                envelope = json.dumps(
                    {"origin": self._instance_id, "match_id": match_id, "event": event}
                )
                await self._redis_client.publish(f"krikbuzz:match:{match_id}", envelope)
            except Exception as exc:
                logger.warning("Redis publish failed for %s: %s", match_id, exc)

    async def start_redis_listener(self) -> None:
        settings = get_settings()
        if not settings.redis_enabled:
            return
        try:
            import redis.asyncio as aioredis

            self._redis_client = aioredis.from_url(settings.redis_url, decode_responses=True)
            await self._redis_client.ping()
            self._redis_task = asyncio.create_task(self._redis_subscribe_loop())
            logger.info("Connected to Redis Pub/Sub at %s", settings.redis_url)
        except Exception as exc:
            logger.warning("Redis unavailable; falling back to local fan-out: %s", exc)
            self._redis_client = None

    async def _redis_subscribe_loop(self) -> None:
        if self._redis_client is None:
            return
        pubsub = self._redis_client.pubsub()
        await pubsub.psubscribe("krikbuzz:match:*")
        try:
            async for message in pubsub.listen():
                if message.get("type") != "pmessage":
                    continue
                try:
                    data = json.loads(message["data"])
                except Exception:
                    continue
                if data.get("origin") == self._instance_id:
                    continue
                match_id = data.get("match_id")
                event = data.get("event")
                if match_id and isinstance(event, dict):
                    await self._fan_out_local(match_id, event)
        except asyncio.CancelledError:
            pass
        finally:
            await pubsub.punsubscribe("krikbuzz:match:*")
            await pubsub.close()

    async def shutdown(self) -> None:
        if self._redis_task:
            self._redis_task.cancel()
        if self._redis_client:
            try:
                await self._redis_client.aclose()
            except Exception:
                pass
            self._redis_client = None
        async with self._lock:
            all_clients = [c for room in self._rooms.values() for c in room]
            self._rooms.clear()
        for client in all_clients:
            await self.disconnect(client)


ws_manager = ConnectionManager()
