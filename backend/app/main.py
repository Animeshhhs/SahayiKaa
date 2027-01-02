"""The web server: every address the website and the extension can call."""

import logging
from pathlib import Path

from fastapi import Cookie, Depends, FastAPI, HTTPException, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.agents import router as chat_router
from app.ai_log import router as ai_log_router
from app.asha import router as asha_router
from app.bulk import router as bulk_router
from app.card_reader import CardResult, Photos, ReadingFailed, get_reading, start_reading
from app.config import settings
from app.db import get_db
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
from app.sheets import router as sheets_router

logging.basicConfig(format="%(asctime)s %(name)s %(message)s")
logging.getLogger("sahayika").setLevel(logging.INFO)

app = FastAPI(title="Sahayika")
app.include_router(chat_router)
app.include_router(ai_log_router)
app.include_router(asha_router)
app.include_router(sheets_router)
app.include_router(bulk_router)  # bulk upload and the assistant's queue


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=50)
    password: str = Field(min_length=1, max_length=200)


class UserResponse(BaseModel):
    """What the browser may know about a user. The password hash is left out."""

    model_config = ConfigDict(from_attributes=True)

    id: int  # the extension keeps each ANM's cards apart with it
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
    return {"message": "Add your vaccine cards here. Check each one, then open U-WIN and the assistant fills them."}


class ReadCardRequest(BaseModel):
    photos: Photos
    backup: bool = False


class ReadingId(BaseModel):
    id: str


@app.post("/api/anm/read-card", response_model=ReadingId)
def anm_read_card(body: ReadCardRequest, user: User = Depends(require_role(Role.ANM))):
    """Starts reading one child's card. The photos are not saved."""
    return {"id": start_reading(user.id, body.photos, body.backup)}


@app.post("/api/anm/read-card/result", response_model=CardResult | None)
def anm_card_result(body: ReadingId, user: User = Depends(require_role(Role.ANM))):
    """The details from the card, or null while the AI is still reading."""
    try:
        result = get_reading(user.id, body.id)
    except ReadingFailed as problem:
        raise HTTPException(status_code=problem.status, detail=str(problem)) from None
    if result and not result.reading.is_vaccine_card:
        raise HTTPException(status_code=422, detail="This does not look like a vaccine card.")
    return result


class StepRequest(BaseModel):
    card: Card
    answers: Answers
    screen: Screen


@app.post("/api/anm/next-step", response_model=Step, dependencies=[Depends(require_role(Role.ANM))])
def anm_next_step(body: StepRequest):
    """The extension sends what it sees on U-WIN and gets back the one next step."""
    return next_step(body.card, body.answers, body.screen, live_allowed=settings.live_uwin)


@app.get("/api/asha/home", response_model=HomeResponse)
def asha_home(user: User = Depends(require_role(Role.ASHA))):
    return {"message": "These are the families in your village. The most urgent are first."}


# In Docker, the built website is copied to backend/static and served from here.
# This must stay last, because it answers every address not matched above.
STATIC_FOLDER = Path(__file__).resolve().parents[1] / "static"
if STATIC_FOLDER.is_dir():
    app.mount("/", StaticFiles(directory=STATIC_FOLDER, html=True), name="website")
