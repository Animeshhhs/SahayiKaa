"""Bulk upload: the ANM adds many cards on the website, and the assistant fills them later.

A card has two stages:
1. An "upload" is being read or waits for the ANM to check it. It is only in memory.
2. A "saved card" was checked by the ANM. It is in the database until she removes it.

The photos and the mother's Aadhaar number are only ever in memory. If the server restarts,
unchecked uploads must be added again, and the assistant searches saved cards by phone.
"""

import logging
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.card_reader import CardResult, Photos, ReadingFailed, read_card
from app.db import get_db
from app.demo_cards import QueueItem, demo_queue
from app.families import record_doses
from app.models import Role, SavedCard, User
from app.playbook import Card
from app.security import require_role
from app.sheets import prepare_row

log = logging.getLogger("sahayika.bulk")
router = APIRouter(prefix="/api/anm")
Anm = Annotated[User, Depends(require_role(Role.ANM))]
Db = Annotated[Session, Depends(get_db)]

MOST_UPLOADS = 30  # for one ANM, so the photos do not fill the memory
TRIES_WHEN_BUSY = 3
WAIT_WHEN_BUSY = 15  # seconds

Status = Literal["waiting", "reading", "check", "failed"]


@dataclass
class Upload:
    user_id: int
    photos: list[str]
    backup: bool = False  # she chose the backup AI for this card
    status: Status = "waiting"
    error: str = ""
    result: CardResult | None = None


_uploads: dict[str, Upload] = {}
_aadhaars: dict[str, str] = {}  # saved card id -> the mother's Aadhaar number
_workers = ThreadPoolExecutor(max_workers=2)  # few, because Google limits free use


def read_upload(upload_id: str) -> None:
    """Runs in the background, for one card."""
    upload = _uploads.get(upload_id)
    if upload is None:
        return  # she removed it while it was waiting
    upload.status = "reading"
    try:
        for tries_left in reversed(range(TRIES_WHEN_BUSY)):
            try:
                result = read_card(upload.photos, upload.backup)
                break
            except ReadingFailed as problem:
                if problem.status != 503 or not tries_left:
                    raise
                time.sleep(WAIT_WHEN_BUSY)
        if not result.reading.is_vaccine_card:
            raise ReadingFailed("This does not look like a vaccine card.")
        upload.result = result
        upload.status = "check"
    except ReadingFailed as problem:
        upload.error = str(problem)
        upload.status = "failed"
    except Exception as problem:  # without this, the card would say "reading" for ever
        log.error("Reading an upload failed: %s", type(problem).__name__)
        upload.error = "Something went wrong. Please try again."
        upload.status = "failed"


def my_upload(upload_id: str, user: User) -> Upload:
    upload = _uploads.get(upload_id)
    if upload is None or upload.user_id != user.id:
        raise HTTPException(404, "This card is gone. Please add the photo again.")
    return upload


def my_card(card_id: str, user: User, db: Session) -> SavedCard:
    card = db.get(SavedCard, card_id)
    if card is None or card.user_id != user.id:
        raise HTTPException(404, "This card is not in your list.")
    return card


# --- Uploads: not checked yet ---


class NewUpload(BaseModel):
    photos: Photos  # of one child


class Retry(BaseModel):
    backup: bool = False


class UploadLine(BaseModel):
    """One line in the list. The numbers from the card are not in it."""

    id: str
    status: Status
    error: str
    child_name: str


class UploadDetails(BaseModel):
    photos: list[str]
    result: CardResult | None


class CheckedCard(BaseModel):
    card: Card
    aadhaar: str = Field(default="", pattern=r"^(\d{12})?$")


def line(upload_id: str, upload: Upload) -> UploadLine:
    name = upload.result.reading.child_name if upload.result else ""
    return UploadLine(id=upload_id, status=upload.status, error=upload.error, child_name=name)


@router.post("/uploads", response_model=UploadLine)
def add_upload(body: NewUpload, user: Anm):
    if sum(upload.user_id == user.id for upload in list(_uploads.values())) >= MOST_UPLOADS:
        raise HTTPException(409, f"Please check some cards first. {MOST_UPLOADS} are waiting.")
    upload_id = uuid.uuid4().hex
    _uploads[upload_id] = Upload(user_id=user.id, photos=body.photos)
    _workers.submit(read_upload, upload_id)
    return line(upload_id, _uploads[upload_id])


@router.get("/uploads", response_model=list[UploadLine])
def list_uploads(user: Anm):
    return [line(key, upload) for key, upload in list(_uploads.items()) if upload.user_id == user.id]


@router.get("/uploads/{upload_id}", response_model=UploadDetails)
def open_upload(upload_id: str, user: Anm):
    return my_upload(upload_id, user)


@router.post("/uploads/{upload_id}/retry", status_code=204)
def retry_upload(upload_id: str, body: Retry, user: Anm):
    upload = my_upload(upload_id, user)
    if upload.status == "failed":
        upload.status, upload.error, upload.backup = "waiting", "", body.backup
        _workers.submit(read_upload, upload_id)


@router.delete("/uploads/{upload_id}", status_code=204)
def remove_upload(upload_id: str, user: Anm):
    my_upload(upload_id, user)
    _uploads.pop(upload_id, None)


@router.post("/uploads/{upload_id}/approve", status_code=204)
def approve_upload(upload_id: str, body: CheckedCard, user: Anm, db: Db):
    """The ANM has checked the card. Save it and forget the photos."""
    saved = db.get(SavedCard, upload_id)
    if saved and saved.user_id == user.id:
        return  # she pressed twice, and the first press saved it
    my_upload(upload_id, user)
    # The same id is used, so pressing twice cannot save the card twice.
    db.add(SavedCard(id=upload_id, user_id=user.id, details=body.card.model_dump(mode="json")))
    try:
        db.commit()
    except IntegrityError:  # both presses came at the same moment, and the other one saved it
        db.rollback()
        return
    if body.aadhaar:
        _aadhaars[upload_id] = body.aadhaar
    _uploads.pop(upload_id, None)


# --- Saved cards: checked, and ready for the assistant ---


class SavedLine(BaseModel):
    id: str
    child_name: str
    done: bool


class CardId(BaseModel):
    id: str


def saved_cards(user: User, db: Session) -> list[SavedCard]:
    cards = select(SavedCard).where(SavedCard.user_id == user.id).order_by(SavedCard.created_at)
    return list(db.scalars(cards))


@router.get("/saved-cards", response_model=list[SavedLine])
def list_saved_cards(user: Anm, db: Db):
    return [
        SavedLine(id=card.id, child_name=card.details["child_name"], done=card.done_at is not None)
        for card in saved_cards(user, db)
    ]


@router.delete("/saved-cards/{card_id}", status_code=204)
def remove_saved_card(card_id: str, user: Anm, db: Db):
    """Removes it from Sahayika only. U-WIN is not changed."""
    db.delete(my_card(card_id, user, db))
    db.commit()
    _aadhaars.pop(card_id, None)


@router.get("/cards", response_model=list[QueueItem])
def assistant_queue(user: Anm, db: Db):
    """What the assistant shows: checked cards that are not done, then the practice cards."""
    queue = []
    for saved in saved_cards(user, db):
        if saved.done_at:
            continue
        aadhaar = _aadhaars.get(saved.id, "")
        card = Card.model_validate(saved.details)
        card.has_aadhaar = bool(aadhaar)  # false after a restart, so the search is by phone
        queue.append(
            QueueItem(
                id=saved.id, note="From the website.", card=card, aadhaar=aadhaar, on_server=True
            )
        )
    return queue + demo_queue()


class DoneCard(CardId):
    # As it was filled: with her corrections, and without the doses that she left out.
    # Cards added in the chat are not in the database, so they always send this.
    card: Card | None = None
    aadhaar: str = Field(default="", pattern=r"^(\d{12})?$")  # the mother's, for the Sheet
    entered: list[str] = []  # the doses that U-WIN did not have before, for the Sheet


@router.post("/cards/done", response_model=CardId)
def card_done(body: DoneCard, user: Anm, db: Db):
    """The assistant calls this only after reading the saved record back from U-WIN."""
    if db.get(SavedCard, body.id) or body.card is None:
        saved = my_card(body.id, user, db)
        saved.done_at = saved.done_at or datetime.now(timezone.utc)
    if body.card:
        child = record_doses(body.card, user, db)
        if child:
            aadhaar = body.aadhaar or _aadhaars.get(body.id, "")
            prepare_row(child, body.card, body.entered, aadhaar, user, db)
    db.commit()
    _aadhaars.pop(body.id, None)
    return {"id": body.id}
