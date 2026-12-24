"""Connects to the database."""

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.config import settings

# pool_pre_ping checks that a connection is still alive before using it.
# Neon closes idle connections, so this avoids errors after a quiet period.
engine = create_engine(settings.sqlalchemy_url, pool_pre_ping=True)
SessionLocal = sessionmaker(engine)


class Base(DeclarativeBase):
    """All database tables inherit from this class."""


def get_db():
    """Give each request its own database session and close it afterwards."""
    with SessionLocal() as db:
        yield db
