"""Database tables."""

import enum
from datetime import date, datetime, timezone

from sqlalchemy import JSON, Date, DateTime, Enum, ForeignKey, String, UniqueConstraint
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


class SavedCard(Base):
    """A vaccine card that the ANM uploaded on the website and checked."""

    __tablename__ = "saved_cards"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # The Card from playbook.py. It has no Aadhaar number, only whether the card has one.
    details: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
    # Set only after the assistant has read the saved record back from U-WIN.
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Child(Base):
    """A child in one village. The ASHA of that village follows up the vaccines."""

    __tablename__ = "children"

    id: Mapped[int] = mapped_column(primary_key=True)
    area: Mapped[str] = mapped_column(String(100), index=True)
    name: Mapped[str] = mapped_column(String(100))
    mother_name: Mapped[str] = mapped_column(String(100), default="")
    phone: Mapped[str] = mapped_column(String(10))
    birth_date: Mapped[date] = mapped_column(Date)
    # Dose -> "2026-12-30", or null if the date is not known.
    doses: Mapped[dict] = mapped_column(JSON)


class Contact(Base):
    """A practice SMS or a home visit."""

    __tablename__ = "contacts"
    # The database itself refuses a second SMS or visit for the same child on the same day.
    __table_args__ = (UniqueConstraint("child_id", "kind", "day", name="one_contact_a_day"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    child_id: Mapped[int] = mapped_column(ForeignKey("children.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(5))  # "sms" or "visit"
    day: Mapped[date] = mapped_column(Date)
    text: Mapped[str] = mapped_column(String(400))  # the SMS, or how the visit went


class GoogleConnection(Base):
    """The Google account that an ANM connected, and her Sheet."""

    __tablename__ = "google_connections"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    # Encrypted. Empty when she disconnected or Google ended the access.
    token: Mapped[str | None] = mapped_column(String(1000))
    # Kept after disconnecting, so that connecting again uses the same Sheet.
    spreadsheet_id: Mapped[str] = mapped_column(String(100))


class SheetRow(Base):
    """One child in the ANM's Sheet. A later visit changes this row and never adds another."""

    __tablename__ = "sheet_rows"

    id: Mapped[str] = mapped_column(String(16), primary_key=True)  # also written in the Sheet
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    phone: Mapped[str] = mapped_column(String(10), default="", server_default="")
    # The mother's. Encrypted, and deleted as soon as the row is in the Sheet.
    aadhaar: Mapped[str | None] = mapped_column(String(200))
    birth_date: Mapped[date | None] = mapped_column(Date)
    # Only the doses that the assistant entered, like {"OPV-1": "2026-04-10"}.
    doses: Mapped[dict] = mapped_column(JSON, default=dict, server_default="{}")
    next_due: Mapped[date | None] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
    # Set only after Google confirms the row. Empty again when there are new doses to add.
    added_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    @property
    def vaccines(self) -> str:
        """For example "OPV-1 (10/04/2026), MR-1 (30/12/2026)", the oldest first."""
        days = sorted(self.doses.items(), key=lambda dose: dose[1] or "")
        return ", ".join(
            f"{dose} ({date.fromisoformat(day):%d/%m/%Y})" if day else dose for dose, day in days
        )


class AiCall(Base):
    """One question to an AI service. Only numbers: nothing that was asked or answered."""

    __tablename__ = "ai_calls"

    id: Mapped[int] = mapped_column(primary_key=True)
    at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True
    )
    task: Mapped[str] = mapped_column(String(20))  # "card" or "chat"
    model: Mapped[str] = mapped_column(String(100))
    result: Mapped[str] = mapped_column(String(20))  # "ok", or a short reason
    seconds: Mapped[float]
    tokens_in: Mapped[int]
    tokens_out: Mapped[int]
    cost: Mapped[float | None]  # in dollars, at the price of that day
