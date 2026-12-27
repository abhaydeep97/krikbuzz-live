"""Export all SQLAlchemy models so Alembic discovers the complete metadata."""

from app.models.ball import Ball, CommentaryJob, InningsSummary
from app.models.base import Base
from app.models.chat import ChatMessage
from app.models.match import Innings, Match, MatchCycle, Player
from app.models.prediction import ALLOWED_BUCKETS, Prediction
from app.models.user import User, UserRole

__all__ = [
    "ALLOWED_BUCKETS",
    "Ball",
    "Base",
    "ChatMessage",
    "CommentaryJob",
    "Innings",
    "InningsSummary",
    "Match",
    "MatchCycle",
    "Player",
    "Prediction",
    "User",
    "UserRole",
]
