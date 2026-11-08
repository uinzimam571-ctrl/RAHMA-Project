"""Disposable local browser-test server; never uses application data."""

import os
from contextlib import asynccontextmanager
from uuid import uuid4

import uvicorn

from app.config import Settings
from app.database import now
from app.main import create_app
from app.security import hash_password


def make_test_app():
    settings = Settings(
        _env_file=None,
        environment="test",
        jwt_secret="browser-test-signing-key-only-not-for-production",
        household_identity_key="browser-test-identity-key-only-not-for-production",
        mongodb_uri=os.environ.get("MONGODB_TEST_URI", "mongodb://127.0.0.1:27017"),
        mongodb_database=f"rahma_e2e_{uuid4().hex}",
        cookie_secure=False,
        public_url="http://127.0.0.1:5174",
        allowed_origins=["http://127.0.0.1:5174"],
    )
    app = create_app(settings)
    original_lifespan = app.router.lifespan_context

    @asynccontextmanager
    async def lifespan(app):
        async with original_lifespan(app):
            encoded = await hash_password("Browser testing passphrase 2026!")
            for role in ("Admin", "Household"):
                await app.state.db.users.insert_one(
                    {
                        "_id": str(uuid4()),
                        "name": f"Test {role}",
                        "email": f"{role.lower()}@example.com",
                        "password_hash": encoded,
                        "role": role,
                        "status": "active",
                        "email_verified": True,
                        "organization_id": None,
                        "auth_version": 1,
                        "phone": "",
                        "district": "",
                        "created_at": now(),
                        "updated_at": now(),
                    }
                )
            try:
                yield
            finally:
                assert settings.mongodb_database.startswith("rahma_e2e_")
                await app.state.db.client.drop_database(settings.mongodb_database)

    app.router.lifespan_context = lifespan
    return app


if __name__ == "__main__":
    uvicorn.run(make_test_app(), host="127.0.0.1", port=8011)
