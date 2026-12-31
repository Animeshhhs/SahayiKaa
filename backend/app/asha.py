"""Everything the ASHA's page can call. She sees only the children of her own village."""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.agents import AADHAAR, ChatAnswer, ChatMessages, answer
from app.card_reader import ReadingFailed
from app.db import get_db
from app.families import VISITS, FamilyChild, children_of, today_in_india, write_sms
from app.models import Contact, Role, User
from app.security import require_role

router = APIRouter(prefix="/api/asha")
Asha = Annotated[User, Depends(require_role(Role.ASHA))]
Db = Annotated[Session, Depends(get_db)]


class Sms(BaseModel):
    text: str = Field(min_length=1, max_length=400)


class Visit(BaseModel):
    result: Literal["reminded", "will_come", "not_home", "refused", "moved_away"]


def my_child(child_id: int, user: User, db: Session) -> FamilyChild:
    for child in children_of(user, db):
        if child.id == child_id:
            return child
    raise HTTPException(404, "This child is not in your village.")


def save_contact(contact: Contact, already: str, db: Session) -> None:
    db.add(contact)
    try:
        db.commit()
    except IntegrityError:  # pressed twice, or two tabs
        db.rollback()
        raise HTTPException(409, already) from None


@router.get("/children", response_model=list[FamilyChild])
def list_children(user: Asha, db: Db):
    return children_of(user, db)


@router.get("/children/{child_id}/sms", response_model=Sms)
def draft_sms(child_id: int, user: Asha, db: Db, language: str = "hindi"):
    text = write_sms(my_child(child_id, user, db), language)
    if not text:
        raise HTTPException(409, "Nothing is due for this child, so there is no message.")
    return {"text": text}


@router.post("/children/{child_id}/sms", status_code=204)
def send_practice_sms(child_id: int, body: Sms, user: Asha, db: Db):
    """Her tap sends it. This is a practice SMS: it is only saved, never really sent."""
    child = my_child(child_id, user, db)
    if AADHAAR.search(body.text):
        raise HTTPException(422, "Please remove the Aadhaar number from the message.")
    sms = Contact(
        child_id=child.id, user_id=user.id, kind="sms", day=today_in_india(), text=body.text
    )
    save_contact(sms, f"{child.name}'s family already got a message today.", db)


@router.post("/children/{child_id}/visit", status_code=204)
def mark_visit(child_id: int, body: Visit, user: Asha, db: Db):
    child = my_child(child_id, user, db)
    visit = Contact(
        child_id=child.id, user_id=user.id, kind="visit", day=today_in_india(), text=body.result
    )
    save_contact(visit, f"Today's visit to {child.name}'s family is already marked.", db)


@router.get(
    "/visit-results",
    response_model=dict[str, str],
    dependencies=[Depends(require_role(Role.ASHA))],
)
def visit_results():
    return VISITS


@router.post("/chat", response_model=ChatAnswer)
def chat(body: ChatMessages, user: Asha, db: Db):
    try:
        return answer(body, user.role, children=children_of(user, db))
    except ReadingFailed as problem:
        raise HTTPException(problem.status, str(problem)) from None
