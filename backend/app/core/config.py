from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables / .env file."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # App
    app_name: str = "Krikbuzz Live"
    environment: Literal["development", "test", "production"] = "development"
    debug: bool = False

    # Database
    database_url: str = "sqlite+aiosqlite:///./krikbuzz_dev.db"

    # Redis
    redis_enabled: bool = False
    redis_url: str = "redis://localhost:6379/0"

    # Auth / JWT
    jwt_secret_key: str = "dev-only-insecure-secret-change-me-in-production-32bytes"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = Field(default=1440, ge=1, le=60 * 24 * 30)

    # CORS
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Admin seed (CLI only)
    admin_seed_email: str | None = None
    admin_seed_password: str | None = None
    admin_seed_name: str = "Krikbuzz Admin"

    # Simulator (Phase 2)
    simulator_enabled: bool = True
    simulator_match_id: str = "demo"
    simulator_ball_interval_seconds: float = Field(default=3.0, ge=0.2, le=60.0)

    # AI (Phase 6)
    ai_provider: Literal["gemini", "openai", "mock"] = "gemini"
    gemini_api_key: str | None = None
    ai_model: str = "gemini-flash-lite-latest"
    ai_timeout_seconds: float = Field(default=8.0, ge=1.0, le=60.0)
    ai_max_retries: int = Field(default=2, ge=0, le=5)
    ai_max_concurrency: int = Field(default=4, ge=1, le=32)
    ai_moderation_fail_closed: bool = True
    # Shared Gemini rate limiter & cooldown (protects free-tier quota and prioritizes Q&A/moderation)
    ai_commentary_enabled: bool = True
    ai_max_calls_per_minute: int = Field(default=10, ge=1, le=1000)
    ai_commentary_max_calls_per_minute: int = Field(default=3, ge=0, le=1000)
    ai_commentary_min_interval_seconds: float = Field(default=18.0, ge=0.0, le=600.0)
    ai_rate_limit_cooldown_seconds: float = Field(default=60.0, ge=5.0, le=900.0)

    @field_validator("cors_origins")
    @classmethod
    def strip_cors(cls, value: str) -> str:
        return value.strip()

    @model_validator(mode="after")
    def validate_production_secrets(self) -> "Settings":
        if self.environment == "production":
            if (
                not self.jwt_secret_key
                or len(self.jwt_secret_key) < 32
                or "CHANGE_ME" in self.jwt_secret_key
                or "dev-only-insecure" in self.jwt_secret_key
            ):
                raise ValueError(
                    "JWT_SECRET_KEY must be a strong random secret (>=32 chars) in production."
                )
        return self

    @property
    def cors_origins_list(self) -> list[str]:
        if not self.cors_origins:
            return []
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
