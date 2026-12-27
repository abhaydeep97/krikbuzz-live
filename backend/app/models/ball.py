import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.security import utcnow
from app.models.base import Base

BigIntType = BigInteger().with_variant(Integer, "sqlite")


class Ball(Base):
    __tablename__ = "balls"
    __table_args__ = (
        UniqueConstraint("match_id", "seq", name="uq_balls_match_seq"),
        CheckConstraint("seq >= 1", name="positive_seq"),
        CheckConstraint("innings_number IN (1, 2)", name="valid_ball_innings"),
        CheckConstraint("over_number >= 1", name="positive_over_number"),
        CheckConstraint("extra_type IN ('none', 'wide', 'no_ball')", name="valid_extra_type"),
        CheckConstraint(
            "commentary_source IN ('pending', 'ai', 'fallback')",
            name="valid_commentary_source",
        ),
        Index("ix_balls_match_seq_replay", "match_id", "seq"),
        Index("ix_balls_cycle_innings_over", "match_cycle_id", "innings_number", "over_number"),
        Index("ix_balls_cycle_striker", "match_cycle_id", "striker_id"),
        Index("ix_balls_cycle_bowler", "match_cycle_id", "bowler_id"),
    )

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    match_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("matches.id", ondelete="CASCADE"), nullable=False
    )
    match_cycle_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("match_cycles.id", ondelete="CASCADE"), nullable=False
    )
    innings_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("innings.id", ondelete="CASCADE"), nullable=False
    )
    innings_number: Mapped[int] = mapped_column(Integer, nullable=False)
    seq: Mapped[int] = mapped_column(BigIntType, nullable=False)
    # 1-indexed over number (e.g., over 1 = 0.1..0.6, over 2 = 1.1..1.6)
    over_number: Mapped[int] = mapped_column(Integer, nullable=False)
    ball_in_over: Mapped[int] = mapped_column(Integer, nullable=False)
    display_over: Mapped[str] = mapped_column(String(12), nullable=False)

    striker_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("players.id", ondelete="RESTRICT"), nullable=False
    )
    non_striker_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("players.id", ondelete="RESTRICT"), nullable=False
    )
    bowler_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("players.id", ondelete="RESTRICT"), nullable=False
    )

    batter_runs: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    extra_runs: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_runs: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    extra_type: Mapped[str] = mapped_column(String(16), nullable=False, default="none")
    is_legal: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    is_wicket: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    wicket_type: Mapped[str | None] = mapped_column(String(32), nullable=True)
    dismissed_player_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("players.id", ondelete="SET NULL"), nullable=True
    )

    event_code: Mapped[str] = mapped_column(String(12), nullable=False)
    commentary: Mapped[str | None] = mapped_column(Text, nullable=True)
    commentary_source: Mapped[str] = mapped_column(
        String(16), nullable=False, default="pending"
    )

    over_completed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    innings_completed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    match_completed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )


class CommentaryJob(Base):
    __tablename__ = "commentary_jobs"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'processing', 'completed', 'failed')",
            name="valid_job_status",
        ),
        Index("ix_commentary_jobs_status_sched", "status", "scheduled_at"),
    )

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    ball_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("balls.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    match_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("matches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    seq: Mapped[int] = mapped_column(BigIntType, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    scheduled_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class InningsSummary(Base):
    __tablename__ = "innings_summaries"
    __table_args__ = (
        CheckConstraint("innings_number IN (1, 2)", name="valid_summary_innings"),
        CheckConstraint("source IN ('ai', 'fallback')", name="valid_summary_source"),
    )

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    match_cycle_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("match_cycles.id", ondelete="CASCADE"), nullable=False, index=True
    )
    innings_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("innings.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    innings_number: Mapped[int] = mapped_column(Integer, nullable=False)
    summary_text: Mapped[str] = mapped_column(Text, nullable=False)
    highlights: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    source: Mapped[str] = mapped_column(String(16), nullable=False, default="fallback")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
