import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.security import utcnow
from app.models.base import Base

ALLOWED_BUCKETS = ("0-5", "6-10", "11+")


class Prediction(Base):
    __tablename__ = "predictions"
    __table_args__ = (
        # Guarantees exactly one prediction per user per over per match cycle.
        UniqueConstraint(
            "user_id",
            "match_cycle_id",
            "innings_number",
            "over_number",
            name="uq_prediction_identity",
        ),
        CheckConstraint("innings_number IN (1, 2)", name="valid_pred_innings"),
        CheckConstraint("over_number >= 1", name="positive_pred_over"),
        CheckConstraint("bucket IN ('0-5', '6-10', '11+')", name="valid_pred_bucket"),
        CheckConstraint("status IN ('pending', 'scored', 'void')", name="valid_pred_status"),
        Index("ix_predictions_leaderboard", "match_id", "status", "user_id"),
        Index(
            "ix_predictions_scoring_lookup",
            "match_cycle_id",
            "innings_number",
            "over_number",
            "status",
        ),
    )

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    match_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("matches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    match_cycle_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("match_cycles.id", ondelete="CASCADE"), nullable=False
    )
    innings_number: Mapped[int] = mapped_column(Integer, nullable=False)
    over_number: Mapped[int] = mapped_column(Integer, nullable=False)
    bucket: Mapped[str] = mapped_column(String(8), nullable=False)

    actual_runs: Mapped[int | None] = mapped_column(Integer, nullable=True)
    points: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_correct: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    scored_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped["User"] = relationship(back_populates="predictions")  # noqa: F821
