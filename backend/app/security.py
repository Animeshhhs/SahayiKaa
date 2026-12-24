"""Passwords, login sessions and role checks."""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Cookie, Depends, HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.models import LoginSession, Role, User

COOKIE_NAME = "sahayika_session"

password_hasher = PasswordHasher()
# Checked when the username does not exist, so that a wrong username takes as
# long as a wrong password and does not reveal which usernames are real.
DUMMY_HASH = password_hasher.hash("no-such-user")


def hash_password(password: str) -> str:
    return password_hasher.hash(password)


def check_login(db: Session, username: str, password: str) -> User | None:
    """Return the user if the username and password are right, otherwise None."""
    user = db.scalar(select(User).where(User.username == username))
    try:
        password_hasher.verify(user.password_hash if user else DUMMY_HASH, password)
    except VerifyMismatchError:
        return None
    return user


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def create_session(db: Session, user: User) -> str:
    """Save a new login session and return the secret token for the cookie."""
    now = datetime.now(timezone.utc)
    db.execute(delete(LoginSession).where(LoginSession.expires_at <= now))
    token = secrets.token_urlsafe(32)
    db.add(
        LoginSession(
            token_hash=hash_token(token),
            user_id=user.id,
            expires_at=now + timedelta(hours=settings.session_hours),
        )
    )
    db.commit()
    return token


def delete_session(db: Session, token: str) -> None:
    db.execute(delete(LoginSession).where(LoginSession.token_hash == hash_token(token)))
    db.commit()


def current_user(
    token: str | None = Cookie(default=None, alias=COOKIE_NAME),
    db: Session = Depends(get_db),
) -> User:
    """Find who is logged in. Error 401 means "please log in"."""
    if token:
        session = db.scalar(
            select(LoginSession).where(
                LoginSession.token_hash == hash_token(token),
                LoginSession.expires_at > datetime.now(timezone.utc),
            )
        )
        if session:
            return session.user
    raise HTTPException(status_code=401, detail="Please log in.")


def require_role(role: Role):
    """Allow only one role. Error 403 means "logged in, but not allowed".

    The role comes from the database, never from what the browser sends.
    """

    def check(user: User = Depends(current_user)) -> User:
        if user.role != role:
            raise HTTPException(status_code=403, detail="You are not allowed to open this.")
        return user

    return check
