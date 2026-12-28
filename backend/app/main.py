"""The web server: every address the website can call."""

from pathlib import Path

from fastapi import Cookie, Depends, FastAPI, HTTPException, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.demo_cards import QueueItem, demo_queue
from app.models import Role, User
from app.playbook import Answers, Card, Screen, Step, next_step
from app.security import (
    COOKIE_NAME,
    check_login,
    create_session,
    current_user,
    delete_session,
    require_role,
)

app = FastAPI(title="Sahayika")


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=50)
    password: str = Field(min_length=1, max_length=200)


class UserResponse(BaseModel):
    """What the browser may know about a user. The password hash is left out."""

    model_config = ConfigDict(from_attributes=True)

    full_name: str
    role: Role
    area: str


class HomeResponse(BaseModel):
    message: str


@app.get("/health")
def health():
    """Shows that the server is running. The hosting service calls this."""
    return {"status": "ok"}


@app.post("/api/login", response_model=UserResponse)
def login(body: LoginRequest, response: Response, db: Session = Depends(get_db)):
    user = check_login(db, body.username.strip().lower(), body.password)
    if user is None:
        raise HTTPException(status_code=401, detail="Wrong username or password.")
    response.set_cookie(
        COOKIE_NAME,
        create_session(db, user),
        max_age=settings.session_hours * 3600,
        httponly=True,  # JavaScript on the page cannot read it
        secure=settings.cookie_secure,  # sent only over https
        samesite="strict",  # not sent when another website calls us
    )
    return user


@app.post("/api/logout", status_code=204)
def logout(
    response: Response,
    token: str | None = Cookie(default=None, alias=COOKIE_NAME),
    db: Session = Depends(get_db),
):
    if token:
        delete_session(db, token)
    response.delete_cookie(COOKIE_NAME)


@app.get("/api/me", response_model=UserResponse)
def me(user: User = Depends(current_user)):
    return user


@app.get("/api/anm/home", response_model=HomeResponse)
def anm_home(user: User = Depends(require_role(Role.ANM))):
    return {"message": "Card upload and your queue will appear here."}


@app.get(
    "/api/anm/cards", response_model=list[QueueItem], dependencies=[Depends(require_role(Role.ANM))]
)
def anm_cards():
    """The ANM's card queue. Made-up cards until card upload is built."""
    return demo_queue()


class StepRequest(BaseModel):
    card: Card
    answers: Answers
    screen: Screen


@app.post("/api/anm/next-step", response_model=Step, dependencies=[Depends(require_role(Role.ANM))])
def anm_next_step(body: StepRequest):
    """The extension sends what it sees on U-WIN and gets back the one next step."""
    return next_step(body.card, body.answers, body.screen)


@app.get("/api/asha/home", response_model=HomeResponse)
def asha_home(user: User = Depends(require_role(Role.ASHA))):
    return {"message": "Your families and due vaccines will appear here."}


# In Docker, the built website is copied to backend/static and served from here.
# This must stay last, because it answers every address not matched above.
STATIC_FOLDER = Path(__file__).resolve().parents[1] / "static"
if STATIC_FOLDER.is_dir():
    app.mount("/", StaticFiles(directory=STATIC_FOLDER, html=True), name="website")
