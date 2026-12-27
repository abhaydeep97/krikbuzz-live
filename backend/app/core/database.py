from collections.abc import AsyncGenerator
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy import event
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import get_settings


def normalize_async_database_url(raw_url: str) -> tuple[str, dict[str, Any]]:
    """Normalize PostgreSQL URLs (including Neon/Render) for SQLAlchemy 2.0 + asyncpg.

    - Leaves SQLite URLs untouched.
    - Converts postgres:// or postgresql:// -> postgresql+asyncpg://.
    - Strips libpq-only query params (sslmode, channel_binding) that crash asyncpg,
      and maps sslmode=require/verify-ca/verify-full to connect_args={'ssl': True}.
    """
    url = raw_url.strip()
    if url.startswith("sqlite"):
        return url, {"check_same_thread": False}

    if url.startswith("postgres://"):
        url = "postgresql+asyncpg://" + url[len("postgres://") :]
    elif url.startswith("postgresql://"):
        url = "postgresql+asyncpg://" + url[len("postgresql://") :]

    parts = urlsplit(url)
    query_items = parse_qsl(parts.query, keep_blank_values=True)
    connect_args: dict[str, Any] = {}
    filtered_items: list[tuple[str, str]] = []
    for k, v in query_items:
        kl = k.lower()
        if kl == "sslmode":
            if v.lower() in ("require", "verify-ca", "verify-full"):
                connect_args["ssl"] = True
            elif v.lower() == "disable":
                connect_args["ssl"] = False
            continue
        if kl == "channel_binding":
            # Not supported by asyncpg; TLS via ssl=True already secures the channel.
            continue
        filtered_items.append((k, v))

    # Neon hosts always require TLS even if sslmode query param was omitted.
    if "neon.tech" in (parts.hostname or "").lower() and "ssl" not in connect_args:
        connect_args["ssl"] = True

    cleaned_url = urlunsplit(
        (parts.scheme, parts.netloc, parts.path, urlencode(filtered_items), parts.fragment)
    )
    return cleaned_url, connect_args


def build_engine(database_url: str | None = None) -> AsyncEngine:
    """Create an async SQLAlchemy 2.0 engine configured for PostgreSQL (incl. Neon) or SQLite."""
    raw_url = database_url or get_settings().database_url
    url, connect_args = normalize_async_database_url(raw_url)
    kwargs: dict[str, Any] = {"pool_pre_ping": True}

    if connect_args:
        kwargs["connect_args"] = connect_args

    if not url.startswith("sqlite"):
        # Conservative pool settings suited for serverless PostgreSQL free tiers (Neon/Render).
        kwargs["pool_size"] = 5
        kwargs["max_overflow"] = 5
        kwargs["pool_recycle"] = 300

    engine = create_async_engine(url, **kwargs)

    if url.startswith("sqlite"):
        @event.listens_for(engine.sync_engine, "connect")
        def _set_sqlite_pragma(dbapi_connection: Any, _connection_record: Any) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return engine


engine = build_engine()
AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI dependency yielding an async database session."""
    async with AsyncSessionLocal() as session:
        yield session
