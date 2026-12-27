"""Secure environment-configured admin seeding command.

Usage:
    ADMIN_SEED_EMAIL=admin@krikbuzz.live \
    ADMIN_SEED_PASSWORD=a-strong-password \
    ADMIN_SEED_NAME="Krikbuzz Admin" \
    python -m app.cli.seed_admin
"""

import asyncio
import sys

from app.core.config import get_settings
from app.core.database import AsyncSessionLocal
from app.core.security import hash_password
from app.models.user import User, UserRole
from app.repositories.user_repository import UserRepository


async def seed_admin() -> int:
    settings = get_settings()
    email = (settings.admin_seed_email or "").strip().lower()
    password = settings.admin_seed_password or ""
    name = (settings.admin_seed_name or "Krikbuzz Admin").strip()

    if not email or "@" not in email:
        print("ERROR: ADMIN_SEED_EMAIL must be set to a valid email address.", file=sys.stderr)
        return 1

    if len(password) < 10 or "CHANGE_ME" in password:
        print(
            "ERROR: ADMIN_SEED_PASSWORD must be set to a strong password (>=10 chars).",
            file=sys.stderr,
        )
        return 1

    async with AsyncSessionLocal() as session:
        repo = UserRepository(session)
        existing = await repo.get_by_email(email)
        if existing is not None:
            updated = False
            if existing.role != UserRole.ADMIN.value:
                existing.role = UserRole.ADMIN.value
                updated = True
            if not existing.is_active:
                existing.is_active = True
                updated = True
            if updated:
                await session.commit()
                print(f"Updated existing account '{email}' to active admin.")
            else:
                print(f"Admin account '{email}' already exists. No changes made.")
            return 0

        admin_user = User(
            email=email,
            name=name,
            password_hash=hash_password(password),
            role=UserRole.ADMIN.value,
            is_active=True,
        )
        await repo.create(admin_user)
        await session.commit()
        print(f"Created admin account '{email}' (id={admin_user.id}).")
        return 0


def main() -> None:
    raise SystemExit(asyncio.run(seed_admin()))


if __name__ == "__main__":
    main()
