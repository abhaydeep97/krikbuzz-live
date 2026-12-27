from collections.abc import AsyncGenerator

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.database import get_db
from app.main import create_app
from app.models import Base
from app.services.ai_service import _ai_rate_limiter


@pytest.fixture(autouse=True)
def _isolate_ai_provider_in_tests(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep pytest deterministic and offline without burning real Gemini quota."""
    monkeypatch.setenv("AI_PROVIDER", "mock")
    monkeypatch.setenv("GEMINI_API_KEY", "")
    get_settings.cache_clear()
    _ai_rate_limiter.reset()
    yield
    _ai_rate_limiter.reset()
    get_settings.cache_clear()


@pytest.fixture
async def db_session(tmp_path) -> AsyncGenerator[AsyncSession, None]:
    db_file = tmp_path / "test_krikbuzz.db"
    engine = create_async_engine(
        f"sqlite+aiosqlite:///{db_file}",
        connect_args={"check_same_thread": False},
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )
    async with session_factory() as session:
        yield session

    await engine.dispose()


@pytest.fixture
async def client(db_session: AsyncSession) -> AsyncGenerator[AsyncClient, None]:
    app = create_app()

    async def _override_get_db() -> AsyncGenerator[AsyncSession, None]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as async_client:
        yield async_client

    app.dependency_overrides.clear()
