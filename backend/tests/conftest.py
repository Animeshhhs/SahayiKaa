"""Shared test setup: a fresh in-memory database for every test."""

import os

# Set before the app is imported, so tests never touch the real database.
os.environ["DATABASE_URL"] = "sqlite://"
os.environ["COOKIE_SECURE"] = "false"
os.environ["GEMINI_API_KEY"] = ""  # tests never call the real AI
os.environ["GROQ_API_KEY"] = ""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.main import app
from app.models import Role, User
from app.security import hash_password

PASSWORD = "test-password"


@pytest.fixture
def db():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    with sessionmaker(engine)() as session:
        for name, role in (("anm", Role.ANM), ("asha", Role.ASHA)):
            session.add(
                User(
                    username=name,
                    full_name=f"Test {name}",
                    role=role,
                    area="Test Village",
                    password_hash=hash_password(PASSWORD),
                )
            )
        session.commit()
        yield session
    engine.dispose()


@pytest.fixture
def client(db):
    app.dependency_overrides[get_db] = lambda: db
    yield TestClient(app)
    app.dependency_overrides.clear()


@pytest.fixture
def login(client):
    def do_login(username, password=PASSWORD):
        return client.post("/api/login", json={"username": username, "password": password})

    return do_login
