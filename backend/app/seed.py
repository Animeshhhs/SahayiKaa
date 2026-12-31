"""Creates the two made-up demo users and five made-up families. Safe to run more than once.

Run from the backend folder: python -m app.seed
"""

from sqlalchemy import select

from app.config import settings
from app.db import SessionLocal
from app.families import demo_children
from app.models import Child, Role, User
from app.security import hash_password

AREA = "Demo Village"
DEMO_USERS = [
    ("anm.demo", "Demo ANM", Role.ANM, settings.demo_anm_password),
    ("asha.demo", "Demo ASHA", Role.ASHA, settings.demo_asha_password),
]


def seed() -> None:
    with SessionLocal() as db:
        for username, full_name, role, password in DEMO_USERS:
            if not password:
                print(f"Skipped {username}: no password is set for it.")
                continue
            user = db.scalar(select(User).where(User.username == username))
            if user is None:
                user = User(username=username)
                db.add(user)
            user.full_name = full_name
            user.role = role
            user.area = AREA
            user.password_hash = hash_password(password)
            print(f"Ready: {username}")
        # Only the first time, so visits and new doses are not lost at every start.
        if db.scalar(select(Child).where(Child.area == AREA)) is None:
            db.add_all(demo_children(AREA))
        db.commit()


if __name__ == "__main__":
    seed()
