from datetime import UTC, datetime, timedelta

import jwt
import pytest
from httpx import AsyncClient
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.security import create_access_token, hash_password, verify_password
from app.models.user import User, UserRole


async def test_health_contract(client: AsyncClient) -> None:
    response = await client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


async def test_signup_creates_fan_and_hides_password(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    response = await client.post(
        "/api/auth/signup",
        json={
            "email": "User@Example.COM",
            "password": "password123",
            "name": "Test   User",
        },
    )
    assert response.status_code == 201
    data = response.json()
    assert "token" in data and isinstance(data["token"], str)
    assert data["user"]["email"] == "user@example.com"
    assert data["user"]["name"] == "Test User"
    assert data["user"]["role"] == "fan"
    assert "password" not in data["user"]
    assert "password_hash" not in data["user"]

    result = await db_session.execute(select(User).where(User.email == "user@example.com"))
    stored_user = result.scalar_one()
    assert stored_user.password_hash.startswith("$argon2id$")
    assert verify_password("password123", stored_user.password_hash) is True
    assert verify_password("wrong-password", stored_user.password_hash) is False


async def test_signup_prevents_role_escalation(client: AsyncClient) -> None:
    response = await client.post(
        "/api/auth/signup",
        json={
            "email": "attacker@example.com",
            "password": "password123",
            "name": "Sneaky User",
            "role": "admin",
        },
    )
    assert response.status_code == 201
    assert response.json()["user"]["role"] == "fan"


async def test_signup_rejects_duplicate_email_case_insensitive(client: AsyncClient) -> None:
    payload = {
        "email": "fan@example.com",
        "password": "password123",
        "name": "Fan One",
    }
    first = await client.post("/api/auth/signup", json=payload)
    assert first.status_code == 201

    second = await client.post(
        "/api/auth/signup",
        json={**payload, "email": "FAN@example.com"},
    )
    assert second.status_code == 409


@pytest.mark.parametrize(
    "payload",
    [
        {"email": "not-an-email", "password": "password123", "name": "Test User"},
        {"email": "shortpw@example.com", "password": "short", "name": "Test User"},
        {"email": "blankname@example.com", "password": "password123", "name": "   "},
    ],
)
async def test_signup_input_validation(client: AsyncClient, payload: dict[str, str]) -> None:
    response = await client.post("/api/auth/signup", json=payload)
    assert response.status_code == 422


async def test_login_success_and_failures(client: AsyncClient) -> None:
    signup_resp = await client.post(
        "/api/auth/signup",
        json={
            "email": "virat@example.com",
            "password": "coverdrive123",
            "name": "Virat Fan",
        },
    )
    assert signup_resp.status_code == 201

    ok = await client.post(
        "/api/auth/login",
        json={"email": "virat@example.com", "password": "coverdrive123"},
    )
    assert ok.status_code == 200
    body = ok.json()
    assert "token" in body
    assert body["user"]["email"] == "virat@example.com"
    assert "password_hash" not in body["user"]

    bad_pw = await client.post(
        "/api/auth/login",
        json={"email": "virat@example.com", "password": "wrong"},
    )
    assert bad_pw.status_code == 401

    unknown = await client.post(
        "/api/auth/login",
        json={"email": "nobody@example.com", "password": "coverdrive123"},
    )
    assert unknown.status_code == 401


async def test_jwt_auth_and_expiration(client: AsyncClient) -> None:
    # Missing token -> 401
    unauth = await client.get("/api/auth/me")
    assert unauth.status_code == 401

    # Invalid token -> 401
    invalid = await client.get(
        "/api/auth/me",
        headers={"Authorization": "Bearer not-a-real-jwt"},
    )
    assert invalid.status_code == 401

    # Create user and get valid token
    signup_resp = await client.post(
        "/api/auth/signup",
        json={
            "email": "rohit@example.com",
            "password": "pullshot123",
            "name": "Rohit Fan",
        },
    )
    token = signup_resp.json()["token"]
    user_id = signup_resp.json()["user"]["id"]

    me = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["id"] == user_id

    # Expired token -> 401
    settings = get_settings()
    expired_token = jwt.encode(
        {
            "sub": user_id,
            "role": "fan",
            "iat": int((datetime.now(UTC) - timedelta(hours=2)).timestamp()),
            "exp": int((datetime.now(UTC) - timedelta(hours=1)).timestamp()),
        },
        settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm,
    )
    expired_resp = await client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {expired_token}"},
    )
    assert expired_resp.status_code == 401


async def test_admin_rbac_enforcement(client: AsyncClient, db_session: AsyncSession) -> None:
    # 1. Unauthenticated -> 401
    assert (await client.get("/api/auth/admin-check")).status_code == 401

    # 2. Fan token -> 403
    fan_resp = await client.post(
        "/api/auth/signup",
        json={
            "email": "normalfan@example.com",
            "password": "password123",
            "name": "Normal Fan",
        },
    )
    fan_token = fan_resp.json()["token"]
    assert (
        await client.get(
            "/api/auth/admin-check",
            headers={"Authorization": f"Bearer {fan_token}"},
        )
    ).status_code == 403

    # 3. Spoofed JWT claiming admin role for a fan DB record -> still 403!
    spoofed_token = create_access_token(
        user_id=fan_resp.json()["user"]["id"],
        role="admin",
    )
    assert (
        await client.get(
            "/api/auth/admin-check",
            headers={"Authorization": f"Bearer {spoofed_token}"},
        )
    ).status_code == 403

    # 4. Real persisted admin user -> 200
    admin = User(
        email="admin@krikbuzz.live",
        name="Admin User",
        password_hash=hash_password("SuperStrongAdminPass!1"),
        role=UserRole.ADMIN.value,
        is_active=True,
    )
    db_session.add(admin)
    await db_session.commit()

    admin_login = await client.post(
        "/api/auth/login",
        json={"email": "admin@krikbuzz.live", "password": "SuperStrongAdminPass!1"},
    )
    assert admin_login.status_code == 200
    admin_token = admin_login.json()["token"]

    admin_check = await client.get(
        "/api/auth/admin-check",
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert admin_check.status_code == 200
    assert admin_check.json()["role"] == "admin"


def test_production_rejects_weak_jwt_secret() -> None:
    with pytest.raises(ValidationError):
        Settings(
            environment="production",
            jwt_secret_key="CHANGE_ME_TO_A_STRONG_RANDOM_SECRET_AT_LEAST_32_CHARS",
        )

    valid = Settings(
        environment="production",
        jwt_secret_key="x" * 40,
    )
    assert valid.environment == "production"
