import json
import time

import pytest

from app import bulk
from app.card_reader import CardResult, ReadingFailed, pretend_reading
from app.models import SavedCard, User
from app.security import hash_password

PHOTO = "/9j/4AAQSkZJRg=="
AADHAAR = "100000000188"
CHECKED = {
    "card": {"child_name": "Meera Demo", "phone": "5550010088", "has_aadhaar": True},
    "aadhaar": AADHAAR,
}


@pytest.fixture(autouse=True)
def empty(monkeypatch):
    monkeypatch.setattr(bulk, "WAIT_WHEN_BUSY", 0)
    yield
    bulk._uploads.clear()
    bulk._aadhaars.clear()


@pytest.fixture
def reads(monkeypatch):
    """Choose what each reading gives, in order. An exception is raised."""

    def set_answers(*answers):
        left = list(answers)

        def read_card(photos, backup):
            answer = left.pop(0)
            if isinstance(answer, Exception):
                raise answer
            return CardResult(reading=answer, pretend=True, backup=backup)

        monkeypatch.setattr(bulk, "read_card", read_card)
        return left

    return set_answers


def upload(client):
    """Add one card and wait until it is read or has failed."""
    upload_id = client.post("/api/anm/uploads", json={"photos": [PHOTO]}).json()["id"]
    return upload_id, wait_for(client, upload_id)


def wait_for(client, upload_id):
    for _ in range(200):
        line = next(x for x in client.get("/api/anm/uploads").json() if x["id"] == upload_id)
        if line["status"] in ("check", "failed"):
            return line
        time.sleep(0.01)
    raise AssertionError("still reading")


def from_website(client):
    return [card for card in client.get("/api/anm/cards").json() if card["on_server"]]


def test_a_card_goes_from_photo_to_done(client, login, db, monkeypatch):
    login("anm")
    upload_id, line = upload(client)
    assert (line["status"], line["child_name"]) == ("check", "Meera Demo")
    assert AADHAAR not in json.dumps(client.get("/api/anm/uploads").json())
    details = client.get(f"/api/anm/uploads/{upload_id}").json()
    assert details["photos"] == [PHOTO] and details["result"]["pretend"] is True
    assert from_website(client) == []  # the assistant never gets an unchecked card

    assert client.post(f"/api/anm/uploads/{upload_id}/approve", json=CHECKED).status_code == 204
    assert client.get("/api/anm/uploads").json() == []  # and the photo is gone
    [item] = from_website(client)
    assert (item["aadhaar"], item["card"]["has_aadhaar"]) == (AADHAAR, True)
    assert AADHAAR not in json.dumps(db.get(SavedCard, upload_id).details)

    # Pressing twice is no error, and does not save it twice.
    assert client.post(f"/api/anm/uploads/{upload_id}/approve", json=CHECKED).status_code == 204
    # The same when both presses come at the same moment: the second does not see the first yet.
    bulk._uploads[upload_id] = bulk.Upload(user_id=db.get(SavedCard, upload_id).user_id, photos=[])
    with monkeypatch.context() as patch:
        patch.setattr(db, "get", lambda *_, **__: None)
        db.expunge_all()
        answer = client.post(f"/api/anm/uploads/{upload_id}/approve", json=CHECKED)
    assert answer.status_code == 204
    bulk._uploads.clear()
    assert len(from_website(client)) == 1

    assert client.post("/api/anm/cards/done", json={"id": upload_id}).status_code == 200
    assert from_website(client) == [] and bulk._aadhaars == {}
    [saved] = client.get("/api/anm/saved-cards").json()
    assert saved == {"id": upload_id, "child_name": "Meera Demo", "done": True}


def test_after_a_restart_the_search_is_by_phone(client, login):
    login("anm")
    upload_id, _ = upload(client)
    client.post(f"/api/anm/uploads/{upload_id}/approve", json=CHECKED)
    bulk._aadhaars.clear()  # what a restart does
    [item] = from_website(client)
    assert (item["aadhaar"], item["card"]["has_aadhaar"]) == ("", False)
    assert item["card"]["phone"] == "5550010088"


def test_tries_again_when_google_is_busy(client, login, reads):
    login("anm")
    left = reads(ReadingFailed("busy", 503), ReadingFailed("busy", 503), pretend_reading())
    assert upload(client)[1]["status"] == "check" and left == []


def test_a_failed_card_can_be_tried_again(client, login, reads):
    login("anm")
    not_a_card = pretend_reading().model_copy(update={"is_vaccine_card": False})
    reads(ReadingFailed("limit", 429), not_a_card, RuntimeError("bug"), pretend_reading())
    upload_id, line = upload(client)
    assert (line["status"], line["error"]) == ("failed", "limit")  # 429 is not repeated by itself
    for words in ("vaccine card", "went wrong", ""):
        assert client.post(f"/api/anm/uploads/{upload_id}/retry", json={}).status_code == 204
        line = wait_for(client, upload_id)
        assert words in line["error"]
    assert line["status"] == "check"


def test_she_can_choose_the_backup_for_a_failed_card(client, login, reads):
    login("anm")
    reads(ReadingFailed("limit", 429), pretend_reading())
    upload_id, _ = upload(client)
    client.post(f"/api/anm/uploads/{upload_id}/retry", json={"backup": True})
    wait_for(client, upload_id)
    assert client.get(f"/api/anm/uploads/{upload_id}").json()["result"]["backup"] is True


def test_too_many_unchecked_cards_are_refused(client, login, monkeypatch):
    monkeypatch.setattr(bulk, "MOST_UPLOADS", 1)
    login("anm")
    upload(client)
    assert client.post("/api/anm/uploads", json={"photos": [PHOTO]}).status_code == 409


def test_nobody_else_can_see_or_change_her_cards(client, login, db):
    login("anm")
    waiting, _ = upload(client)
    saved, _ = upload(client)
    client.post(f"/api/anm/uploads/{saved}/approve", json=CHECKED)

    def everything():
        return [
            client.get(f"/api/anm/uploads/{waiting}"),
            client.post(f"/api/anm/uploads/{waiting}/retry", json={}),
            client.post(f"/api/anm/uploads/{waiting}/approve", json=CHECKED),
            client.post(f"/api/anm/uploads/{saved}/approve", json=CHECKED),
            client.delete(f"/api/anm/uploads/{waiting}"),
            client.post("/api/anm/cards/done", json={"id": saved}),
            client.delete(f"/api/anm/saved-cards/{saved}"),
        ]

    lists = ("uploads", "saved-cards", "cards")
    password = hash_password("test-password")
    db.add(User(username="anm2", full_name="Other", role="anm", area="X", password_hash=password))
    db.commit()
    login("anm2")
    assert {answer.status_code for answer in everything()} == {404}
    assert client.get("/api/anm/uploads").json() == client.get("/api/anm/saved-cards").json() == []
    assert from_website(client) == []

    login("asha")
    assert {answer.status_code for answer in everything()} == {403}
    assert {client.get(f"/api/anm/{name}").status_code for name in lists} == {403}
    client.post("/api/logout")
    assert {answer.status_code for answer in everything()} == {401}

    login("anm")
    assert client.delete(f"/api/anm/uploads/{waiting}").status_code == 204
    assert client.delete(f"/api/anm/saved-cards/{saved}").status_code == 204
    assert client.get("/api/anm/uploads").json() == client.get("/api/anm/saved-cards").json() == []
