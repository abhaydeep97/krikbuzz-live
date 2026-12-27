from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_admin
from app.core.database import get_db
from app.models.user import User
from app.schemas.auth import AuthResponse, LoginRequest, SignupRequest, UserPublic
from app.services.auth_service import AuthService

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
async def signup(payload: SignupRequest, db: AsyncSession = Depends(get_db)) -> AuthResponse:
    """Register a new fan account and return a JWT Bearer token."""
    return await AuthService(db).signup(payload)


@router.post("/login", response_model=AuthResponse)
async def login(payload: LoginRequest, db: AsyncSession = Depends(get_db)) -> AuthResponse:
    """Authenticate an existing user and return a JWT Bearer token."""
    return await AuthService(db).login(payload)


@router.get("/me", response_model=UserPublic)
async def me(current_user: User = Depends(get_current_user)) -> UserPublic:
    """Return the authenticated user's safe public profile."""
    return UserPublic.model_validate(current_user)


@router.get("/admin-check")
async def admin_check(admin_user: User = Depends(require_admin)) -> dict[str, str]:
    """Utility endpoint verifying admin RBAC enforcement (401/403)."""
    return {"status": "ok", "role": admin_user.role, "user_id": admin_user.id}
