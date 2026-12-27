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
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.security import utcnow
from app.models.base import Base

BigIntPK = BigInteger().with_variant(Integer, "sqlite")


class Match(Base):
    __tablename__ = "matches"
    __table_args__ = (
        CheckConstraint("status IN ('live', 'paused', 'completed')", name="valid_match_status"),
        CheckConstraint("overs_limit >= 1 AND overs_limit <= 50", name="valid_overs_limit"),
        CheckConstraint("last_seq >= 0", name="non_negative_last_seq"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    team_a: Mapped[str] = mapped_column(String(100), nullable=False)
    team_b: Mapped[str] = mapped_column(String(100), nullable=False)
    overs_limit: Mapped[int] = mapped_column(Integer, nullable=False, default=20)
    is_demo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="live")
    # Indexed reference to active cycle (kept without circular FK for clean migrations).
    current_cycle_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    # Strictly monotonic delivery sequence number — NEVER resets across demo cycles.
    last_seq: Mapped[int] = mapped_column(BigIntPK, nullable=False, default=0)
    current_innings_no: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    cycles: Mapped[list["MatchCycle"]] = relationship(
        back_populates="match", cascade="all, delete-orphan"
    )
    players: Mapped[list["Player"]] = relationship(
        back_populates="match", cascade="all, delete-orphan"
    )


class MatchCycle(Base):
    __tablename__ = "match_cycles"
    __table_args__ = (
        UniqueConstraint("match_id", "cycle_number", name="uq_match_cycle_number"),
        CheckConstraint("status IN ('live', 'completed')", name="valid_cycle_status"),
        Index("ix_match_cycles_match_status", "match_id", "status"),
    )

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    match_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("matches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    cycle_number: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="live")
    winner: Mapped[str | None] = mapped_column(String(100), nullable=True)
    result_summary: Mapped[str | None] = mapped_column(String(255), nullable=True)
    target_runs: Mapped[int | None] = mapped_column(Integer, nullable=True)
    current_innings_no: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    # Persisted simulator snapshot (striker, non-striker, bowler, queues, overs bowled)
    sim_state_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    match: Mapped["Match"] = relationship(back_populates="cycles")
    innings_list: Mapped[list["Innings"]] = relationship(
        back_populates="cycle", cascade="all, delete-orphan"
    )


class Player(Base):
    __tablename__ = "players"
    __table_args__ = (
        UniqueConstraint("match_id", "team_name", "name", name="uq_player_identity"),
        CheckConstraint(
            "role IN ('batter', 'bowler', 'allrounder', 'wicketkeeper')",
            name="valid_player_role",
        ),
        Index("ix_players_match_team_order", "match_id", "team_name", "batting_order"),
    )

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    match_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("matches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    team_name: Mapped[str] = mapped_column(String(100), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    role: Mapped[str] = mapped_column(String(24), nullable=False)
    batting_order: Mapped[int] = mapped_column(Integer, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    match: Mapped["Match"] = relationship(back_populates="players")


class Innings(Base):
    __tablename__ = "innings"
    __table_args__ = (
        UniqueConstraint("match_cycle_id", "innings_number", name="uq_cycle_innings_number"),
        CheckConstraint("innings_number IN (1, 2)", name="valid_innings_number"),
        CheckConstraint("status IN ('live', 'completed')", name="valid_innings_status"),
        CheckConstraint("wickets >= 0 AND wickets <= 10", name="valid_wickets"),
    )

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    match_cycle_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("match_cycles.id", ondelete="CASCADE"), nullable=False, index=True
    )
    innings_number: Mapped[int] = mapped_column(Integer, nullable=False)
    batting_team: Mapped[str] = mapped_column(String(100), nullable=False)
    bowling_team: Mapped[str] = mapped_column(String(100), nullable=False)
    runs: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    wickets: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    legal_balls: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    extras: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    wides: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    no_balls: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    target_runs: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="live")
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    cycle: Mapped["MatchCycle"] = relationship(back_populates="innings_list")
