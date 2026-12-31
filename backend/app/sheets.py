"""Adds saved entries to the ANM's own Google Sheet, only when she taps "Add to Sheet".

How she connects (OAuth):
1. Our website sends her to Google's own page. We never see her Google password.
2. Google sends her back to our website with a code that works once.
3. Our server swaps the code for a "refresh token", which is saved encrypted.

We ask only for "drive.file": files that Sahayika made itself. We cannot see her other files.
"""

import base64
import hashlib
import logging
import secrets
import time
from datetime import date, datetime, timezone
from typing import Annotated
from urllib.parse import quote, urlencode

import httpx
from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, Cookie, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.demo_cards import INDIA
from app.models import GoogleConnection, Role, SheetRow, User
from app.playbook import Card
from app.schedule import next_due
from app.security import COOKIE_NAME, hash_token, require_role

log = logging.getLogger("sahayika.sheets")
router = APIRouter(prefix="/api/anm/sheets")
Anm = Annotated[User, Depends(require_role(Role.ANM))]
Db = Annotated[Session, Depends(get_db)]

LOGIN_PAGE = "https://accounts.google.com/o/oauth2/v2/auth"
TOKENS = "https://oauth2.googleapis.com/token"
REVOKE = "https://oauth2.googleapis.com/revoke"
SHEETS = "https://sheets.googleapis.com/v4/spreadsheets"
SCOPE = "https://www.googleapis.com/auth/drive.file"

TAB = "Entries"
HEADER = ["Entry ID", "Name", "Birth date", "Vaccines", "Date given", "Next due", "Time added"]
WAITS = [0, 2, 5]  # seconds before each try


class TryLater(Exception):
    """A timeout, a limit or a problem at Google. Trying again can help."""


class ConnectAgain(Exception):
    """Google ended the access. Only the ANM can fix it."""


class NotWritten(Exception):
    """Trying again does not help. The message tells her why."""


# --- Talking to Google ---


def google(method: str, url: str, token: str = "", **body) -> dict:
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    try:
        response = httpx.request(method, url, headers=headers, timeout=10, **body)
    except httpx.HTTPError:
        raise TryLater from None
    status = response.status_code
    if status == 429 or status >= 500:
        raise TryLater
    if status == 401 or (status == 400 and url == TOKENS):
        raise ConnectAgain
    if status == 404:
        raise NotWritten("Your Sheet was not found. Please connect Google again to make a new one.")
    if status == 400:
        raise NotWritten(f'The Sheet was changed. Its first tab must be called "{TAB}".')
    if status != 200:
        log.warning("Google answered with status %d", status)
        raise NotWritten("Google refused. Is the Google Sheets API turned on for this project?")
    return response.json()


def lock_box() -> Fernet:
    """Encrypts the tokens. The key is made from our secret, which is never in the database."""
    key = hashlib.sha256(b"google tokens" + settings.google_client_secret.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def ask_for_token(**details) -> dict:
    ours = {"client_id": settings.google_client_id, "client_secret": settings.google_client_secret}
    return google("POST", TOKENS, data=ours | details)


def access_token(connection: GoogleConnection) -> str:
    """A key that works for one hour. It is never saved."""
    try:
        refresh = lock_box().decrypt(connection.token.encode()).decode()
    except InvalidToken:  # our secret was changed
        raise ConnectAgain from None
    return ask_for_token(grant_type="refresh_token", refresh_token=refresh)["access_token"]


def create_sheet(token: str) -> str:
    cells = [{"userEnteredValue": {"stringValue": title}} for title in HEADER]
    body = {
        "properties": {"title": "Sahayika entries"},
        "sheets": [{"properties": {"title": TAB}, "data": [{"rowData": [{"values": cells}]}]}],
    }
    return google("POST", SHEETS, token, json=body)["spreadsheetId"]


def ids_in_sheet(token: str, sheet: str) -> set[str]:
    """The entry IDs that are already there. Refuses a Sheet with other columns."""
    ranges = urlencode([("ranges", f"{TAB}!A1:G1"), ("ranges", f"{TAB}!A:A")])
    found = google("GET", f"{SHEETS}/{sheet}/values:batchGet?{ranges}", token)["valueRanges"]
    if found[0].get("values") != [HEADER]:
        raise NotWritten("The Sheet's columns were changed, so I did not write anything.")
    return {line[0] for line in found[1].get("values", []) if line}


def show(day: date | None) -> str:
    return f"{day:%d/%m/%Y}" if day else ""


def write_row(row: SheetRow, connection: GoogleConnection) -> int:
    """Returns the number of tries. Before every try it looks if the row is already there,
    because Google may have saved it although its answer never reached us."""
    now = datetime.now(INDIA)
    days = [show(row.given), show(row.next_due)]
    cells = [row.id, row.name, show(row.birth_date), row.vaccines, *days, f"{now:%d/%m/%Y %H:%M}"]
    sheet = connection.spreadsheet_id
    # RAW: a name that starts with "=" stays a text and never becomes a formula.
    address = f"{SHEETS}/{sheet}/values/{quote(f'{TAB}!A:G')}:append?valueInputOption=RAW"
    for tries, wait in enumerate(WAITS, start=1):
        time.sleep(wait)
        try:
            token = access_token(connection)
            if row.id not in ids_in_sheet(token, sheet):
                google("POST", address, token, json={"values": [cells]})
            return tries
        except TryLater:
            continue
    raise TryLater


# --- Preparing a row, after U-WIN has the entry ---


def prepare_row(card_id: str, card: Card, user: User, db: Session) -> None:
    """Called when the saved record was read back. It writes nothing to Google."""
    dates = [day for day in card.doses.values() if day]
    if card.kind != "child" or not dates:
        return
    given = max(dates)  # a card cannot have a dose after the session's date
    # The same card on the same day is the same entry, however often this is called.
    entry = hashlib.sha256(f"{user.id}:{card_id}:{given}".encode()).hexdigest()[:16]
    if db.get(SheetRow, entry):
        return
    row = SheetRow(
        id=entry,
        user_id=user.id,
        name=card.child_name or f"Baby of {card.mother_name}",
        birth_date=card.birth_date,
        vaccines=", ".join(dose for dose, day in card.doses.items() if day == given),
        given=given,
        next_due=next_due(card.birth_date, card.doses, given) if card.birth_date else None,
    )
    db.add(row)


# --- What the website can call ---


class RowLine(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    birth_date: date | None
    vaccines: str
    given: date
    next_due: date | None
    added_at: datetime | None


class SheetPage(BaseModel):
    set_up: bool
    connect_url: str
    sheet_url: str  # empty when she is not connected
    rows: list[RowLine]


class GoogleCode(BaseModel):
    code: str = Field(min_length=1, max_length=1000)
    state: str = Field(min_length=1, max_length=200)


def state_for(login: str) -> str:
    """Proves that the answer from Google belongs to this login, not to someone else's."""
    return hash_token(f"google {login}")


def explain(problem: Exception, connection: GoogleConnection | None, db: Session):
    if isinstance(problem, ConnectAgain):
        if connection:
            connection.token = None
            db.commit()
        return HTTPException(409, "Google ended the access. Please connect Google again.")
    if isinstance(problem, NotWritten):
        return HTTPException(409, str(problem))
    return HTTPException(503, "Google is not answering. The row is not added. Please try again.")


@router.get("", response_model=SheetPage)
def sheet_page(user: Anm, db: Db, login: Annotated[str, Cookie(alias=COOKIE_NAME)]):
    connection = db.get(GoogleConnection, user.id)
    connected = connection is not None and connection.token is not None
    question = {
        "client_id": settings.google_client_id,
        "redirect_uri": settings.app_url,
        "response_type": "code",
        "scope": SCOPE,
        "access_type": "offline",  # so that Google gives a refresh token
        "prompt": "consent",
        "state": state_for(login),
    }
    rows = select(SheetRow).where(SheetRow.user_id == user.id)
    return {
        "set_up": bool(settings.google_client_id and settings.google_client_secret),
        "connect_url": f"{LOGIN_PAGE}?{urlencode(question)}",
        "sheet_url": (
            f"https://docs.google.com/spreadsheets/d/{connection.spreadsheet_id}"
            if connected
            else ""
        ),
        "rows": db.scalars(rows.order_by(SheetRow.created_at.desc()).limit(50)),
    }


@router.post("/connect", status_code=204)
def connect(
    body: GoogleCode, user: Anm, db: Db, login: Annotated[str, Cookie(alias=COOKIE_NAME)]
):
    if not secrets.compare_digest(body.state.encode(), state_for(login).encode()):
        raise HTTPException(400, "Please press Connect Google again.")
    connection = db.get(GoogleConnection, user.id)
    try:
        answer = ask_for_token(
            grant_type="authorization_code", code=body.code, redirect_uri=settings.app_url
        )
        if SCOPE not in answer.get("scope", "").split() or not answer.get("refresh_token"):
            raise NotWritten("Google did not give access to the Sheet. Please allow it.")
        token, sheet = answer["access_token"], ""
        if connection:
            try:
                ids_in_sheet(token, connection.spreadsheet_id)
                sheet = connection.spreadsheet_id  # her old Sheet is still fine
            except NotWritten:
                pass  # deleted, changed or in another Google account, so make a new one
        sheet = sheet or create_sheet(token)
    except (TryLater, ConnectAgain, NotWritten) as problem:
        raise explain(problem, None, db) from None
    secret = lock_box().encrypt(answer["refresh_token"].encode()).decode()
    db.merge(GoogleConnection(user_id=user.id, token=secret, spreadsheet_id=sheet))
    db.commit()


@router.delete("/connect", status_code=204)
def disconnect(user: Anm, db: Db):
    connection = db.get(GoogleConnection, user.id)
    if not connection or not connection.token:
        return
    try:
        refresh = lock_box().decrypt(connection.token.encode()).decode()
        httpx.post(REVOKE, data={"token": refresh}, timeout=10)
    except (InvalidToken, httpx.HTTPError):
        pass  # our copy is deleted anyway
    connection.token = None
    db.commit()


@router.post("/rows/{row_id}", status_code=204)
def add_to_sheet(row_id: str, user: Anm, db: Db):
    """Her tap. The database locks the row, so two taps cannot write at the same time."""
    row = db.get(SheetRow, row_id, with_for_update=True)
    if row is None or row.user_id != user.id:
        raise HTTPException(404, "This entry is not in your list.")
    if row.added_at:
        return
    connection = db.get(GoogleConnection, user.id)
    if connection is None or connection.token is None:
        raise HTTPException(409, "Please connect Google first.")
    started, result, tries = time.monotonic(), "failed", len(WAITS)
    try:
        tries = write_row(row, connection)
        row.added_at = datetime.now(timezone.utc)
        db.commit()
        result = "added"
    except (TryLater, ConnectAgain, NotWritten) as problem:
        raise explain(problem, connection, db) from None
    finally:
        seconds = time.monotonic() - started
        log.info("sheet entry=%s result=%s tries=%d seconds=%.1f", row_id, result, tries, seconds)
