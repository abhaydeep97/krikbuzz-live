from fastapi import APIRouter

router = APIRouter(tags=["health"])


@router.get("/api/health")
async def health_check() -> dict[str, str]:
    """Mandatory evaluator health check endpoint."""
    return {"status": "ok"}
