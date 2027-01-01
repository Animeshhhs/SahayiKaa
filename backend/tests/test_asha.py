import json
from datetime import date, timedelta

import pytest

from app import agents
from app.config import settings
from app.families import demo_children, today_in_india
from app.models import Child
from app.schedule import LAST_DOSES, add_months, due_date, due_doses, next_due

BORN = date(2026, 1, 1)
BIRTH = {"BCG": BORN, "OPV-0": BORN, "Hep B-0": BORN}


def due_on(day, given=BIRTH):
    return {dose.dose: dose.status for dose in due_doses(BORN, given, day)}


# --- The due dates ---


def test_due_dates_follow_the_card():
    assert due_date("Penta-1", BORN) == BORN + timedelta(weeks=6)
    assert due_date("MR-1", BORN) == date(2026, 10, 1)
    assert due_date("Vit A-9", BORN) == due_date("DPT Booster-2", BORN) == date(2031, 1, 1)
    assert add_months(date(2026, 8, 31), 6) == date(2027, 2, 28)


@pytest.mark.parametrize(
    "days, status", [(27, None), (28, "soon"), (42, "due"), (70, "due"), (71, "overdue")]
)
def test_a_dose_becomes_due_then_overdue(days, status):
    assert due_on(BORN + timedelta(days=days)).get("Penta-1") == status


def test_only_the_next_dose_and_never_a_dose_already_given():
    due = due_on(BORN + timedelta(weeks=20), BIRTH | {"Penta-1": None})
    assert "Penta-1" not in due and "Penta-3" not in due and due["Penta-2"] == "overdue"


def test_a_late_dose_moves_the_next_one():
    late = BORN + timedelta(weeks=12)
    given = BIRTH | {"Penta-1": late}
    assert "Penta-2" not in due_on(late + timedelta(weeks=1), given)
    assert due_on(late + timedelta(weeks=4), given)["Penta-2"] == "due"


def test_an_earlier_missing_dose_is_never_called_overdue():
    due = due_on(BORN + timedelta(weeks=20), BIRTH | {"Penta-2": BORN + timedelta(weeks=10)})
    assert due["Penta-1"] == "ask_anm" and due["Penta-3"] == "overdue"


def test_a_missed_birth_dose_or_a_very_late_dose_goes_to_the_anm():
    due = due_on(BORN + timedelta(weeks=40), {"BCG": BORN, "OPV-0": BORN})
    assert due["Hep B-0"] == due["Penta-1"] == "ask_anm"


# --- Her list ---


@pytest.fixture
def village(db):
    db.add_all(demo_children("Test Village"))
    db.add_all(demo_children("Other Village")[:1])
    db.commit()
    return {child.name: child.id for child in db.query(Child).filter_by(area="Test Village")}


def other_child(db):
    return db.query(Child).filter_by(area="Other Village").one().id


def test_she_sees_only_her_village_most_urgent_first(client, login, village):
    login("asha")
    children = client.get("/api/asha/children").json()
    assert [(c["name"].split()[0], c["status"]) for c in children] == [
        ("Anaya", "overdue"),
        ("Ishaan", "due"),
        ("Tara", "soon"),
        ("Vihaan", "ask_anm"),
        ("Diya", "nothing_due"),
    ]


def test_another_village_and_other_roles_are_refused(client, login, db, village):
    path = f"/api/asha/children/{other_child(db)}"
    assert client.get("/api/asha/children").status_code == 401
    login("asha")
    assert client.get(f"{path}/sms").status_code == 404
    assert client.post(f"{path}/sms", json={"text": "hello"}).status_code == 404
    assert client.post(f"{path}/visit", json={"result": "reminded"}).status_code == 404
    login("anm")
    assert client.get("/api/asha/children").status_code == 403
    assert client.get("/api/asha/visit-results").status_code == 403
    assert client.post("/api/asha/chat", json={"text": "hi"}).status_code == 403


def test_one_sms_and_one_visit_a_day(client, login, village):
    login("asha")
    path = f"/api/asha/children/{village['Anaya Demo']}"
    text = client.get(f"{path}/sms").json()["text"]
    assert "Penta-2" in text and "Penta-1" not in text
    assert client.post(f"{path}/sms", json={"text": text}).status_code == 204
    assert client.post(f"{path}/sms", json={"text": text}).status_code == 409
    assert client.post(f"{path}/visit", json={"result": "not_home"}).status_code == 204
    assert client.post(f"{path}/visit", json={"result": "will_come"}).status_code == 409
    first = client.get("/api/asha/children").json()[0]
    today = today_in_india().isoformat()
    assert (first["last_sms"], first["last_visit"]) == (today, today)
    assert first["last_visit_result"] == "Nobody at home"


def test_no_sms_when_nothing_is_due_or_with_an_aadhaar_number(client, login, village):
    login("asha")
    assert client.get(f"/api/asha/children/{village['Diya Demo']}/sms").status_code == 409
    path = f"/api/asha/children/{village['Anaya Demo']}/sms"
    assert client.post(path, json={"text": "ID 1000 0000 0188"}).status_code == 422


# --- The ANM's saved card updates the list ---


def finish(client, **changes):
    today = today_in_india()
    card = {
        "child_name": "ISHAAN",  # a first name is enough
        "phone": "5550030002",
        "birth_date": (today - timedelta(weeks=6)).isoformat(),
        "doses": {"Penta-1": today.isoformat(), "BCG": None},
    }
    body = {"id": "chat-card", "card": card | changes}
    assert client.post("/api/anm/cards/done", json=body).status_code == 200


def test_a_saved_card_updates_the_right_child(client, login, db, village):
    login("anm")
    finish(client)
    finish(client)  # again, for example after a lost connection
    child = db.get(Child, village["Ishaan Demo"])
    assert child.doses["Penta-1"] == today_in_india().isoformat()
    assert child.doses["BCG"] is not None, "a known date must not be lost"
    assert db.query(Child).filter_by(area="Test Village").count() == 5


def test_a_new_child_is_added_and_a_twin_is_not_mixed_up(client, login, db, village):
    login("anm")
    finish(client, child_name="Zoya Demo")
    assert db.query(Child).filter_by(name="Zoya Demo", area="Test Village").count() == 1
    assert "Penta-1" not in db.get(Child, village["Ishaan Demo"]).doses
    # Similar names are not enough: these are twins.
    finish(client, child_name="Ishan Demo")
    assert db.query(Child).filter_by(name="Ishan Demo", area="Test Village").count() == 1


def test_a_baby_keeps_one_line_after_getting_a_name(client, login, db, village):
    login("anm")
    family = {"phone": "5550039999", "mother_name": "Lata Demo"}
    for name in ("", "Baby of Lata Demo", "Rohan", "Rohan Demo", "ROHAN"):
        finish(client, child_name=name, **family)
    [child] = db.query(Child).filter_by(phone="5550039999").all()
    assert child.name == "Rohan Demo"


# --- The follow-up agent ---


@pytest.fixture
def chat(client, login, village, monkeypatch):
    monkeypatch.setattr(settings, "groq_api_key", "test-key")
    login("asha")
    seen = []

    def send_text(text, *replies):
        left = list(replies)

        def ask_model(messages, tools):
            seen.append(json.dumps(messages, ensure_ascii=False))
            return left.pop(0), 100

        monkeypatch.setattr(agents, "ask_model", ask_model)
        response = client.post("/api/asha/chat", json={"text": text})
        assert response.status_code == 200, response.text
        return response.json()

    send_text.seen = seen
    return send_text


def use(tool, **args):
    return {"tool_calls": [{"id": "1", "function": {"name": tool, "arguments": json.dumps(args)}}]}


def test_the_agent_reads_the_list_and_never_gets_phone_numbers(chat):
    answer = chat("Who is overdue?", use("get_due_list", status="overdue"), {"content": "Anaya."})
    assert (answer["agent"], answer["reply"]) == ("follow_up", "Anaya.")
    assert "Anaya Demo" in chat.seen[1] and "Ishaan" not in chat.seen[1]
    assert "5550030001" not in chat.seen[1]


def test_the_agent_only_prepares_an_sms_or_visit(chat, client, village):
    child = village["Anaya Demo"]
    sms = chat("Anaya ki maa ko SMS likho", use("draft_sms", child_id=child, language="hinglish"))
    assert sms["child_id"] == child and "Penta-2" in sms["sms"]
    visit = chat("Anaya ghar par nahi thi", use("draft_visit", child_id=child, result="not_home"))
    assert (visit["child_id"], visit["visit"]) == (child, "not_home")
    first = client.get("/api/asha/children").json()[0]
    assert first["last_sms"] is None and first["last_visit"] is None


def test_the_agent_cannot_reach_another_village_or_the_anms_tools(chat, db):
    answer = chat(
        "send it",
        use("draft_sms", child_id=other_child(db)),
        use("fill_entry", card_id="twin"),
        {"content": "I cannot."},
    )
    assert answer["tools"] == ["draft_sms (blocked)", "fill_entry (blocked)"]
    assert answer["sms"] == ""


def test_a_child_with_the_five_last_doses_is_fully_vaccinated():
    given = {dose: add_months(BORN, 16) for dose in LAST_DOSES}
    for day in (add_months(BORN, 24), add_months(BORN, 60)):  # Vit A-3, and DPT Booster-2
        assert due_doses(BORN, given, day) == [] and next_due(BORN, given, day) is None
    # One of the five is missing, so the reminders go on.
    del given["MR-2"]
    assert "Vit A-3" in [dose.dose for dose in due_doses(BORN, given, add_months(BORN, 24))]
