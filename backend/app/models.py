"""Database tables."""

import enum
from datetime import datetime

from sqlalchemy import DateTime, Enum, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


class Role(str, enum.Enum):
    ANM = "anm"
    ASHA = "asha"


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(50), unique=True)
    full_name: Mapped[str] = mapped_column(String(100))
    # Stored as the text "anm" or "asha". The database rejects any other value.
    role: Mapped[Role] = mapped_column(
        Enum(
            Role,
            name="user_role",
            native_enum=False,
            create_constraint=True,
            values_callable=lambda roles: [role.value for role in roles],
        )
    )
    # Later phases use this to stop a user seeing another area's patients.
    area: Mapped[str] = mapped_column(String(100))
    # Only the hash is stored, never the password itself.
    password_hash: Mapped[str] = mapped_column(String(255))


class LoginSession(Base):
    """One row for each browser that is logged in."""

    __tablename__ = "login_sessions"

    # The hash of the cookie, so a leaked database cannot be used to log in.
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    user: Mapped[User] = relationship()
