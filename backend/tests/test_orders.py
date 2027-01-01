"""What she may say while a card is being filled. The AI's answers are made up here."""

import json
from datetime import date

import pytest

from app import agents
from app.config import settings
from app.models import Role
from app.orders import Work, vaccines_in
from app.tools import Context, dispatch, read_day

SESSION = "2026-12-30"
OPEN = {"MR-1": "eligible", "JE-1": "eligible", "Vit A-1": "eligible", "OPV - Booster": "eligible"}
WORK = {
    "question": "RVV-1: U-WIN has 08/05/2026, the card says 10/04/2026",
    "options": ["Yes, keep U-WIN's date", "No, stop here"],
    "doses": {"RVV-1": "2026-04-10", "PCV-1": "2026-04-10"},
    "saved": ["RVV-1"],
    "dose_states": OPEN,
}


@pytest.fixture
def order(client, login, monkeypatch):
    monkeypatch.setattr(settings, "groq_api_key", "test-key")
    login("anm")
    seen = []

    def send(text, reply, **work):
        def ask_model(messages, tools):
            seen.append(json.dumps(messages, ensure_ascii=False))
            return reply, 100

        monkeypatch.setattr(agents, "ask_model", ask_model)
        body = {"text": text, "work": WORK | work, "session_date": SESSION}
        response = client.post("/api/anm/order", json=body)
        assert response.status_code == 200, response.text
        return response.json()

    send.seen = seen
    return send


def use(tool, **args):
    return {"tool_calls": [{"id": "1", "function": {"name": tool, "arguments": json.dumps(args)}}]}


def add(*doses, **more):
    return use("change_doses", add=list(doses), **more)


def test_adds_the_doses_she_names_with_the_sessions_date(order):
    said = "can you add mr1 je and vitamin A"
    answer = order(said, add("mr1", "je", "vitamin A"))
    assert answer["add"] == {"MR-1": SESSION, "JE-1": SESSION, "Vit A-1": SESSION}
    assert "Is this right?" in answer["reply"] and "30/12/2026" in answer["reply"]


@pytest.mark.parametrize(
    "dose, work, words",
    [
        ("MR-2", {}, "not accepting MR-2"),
        ("RVV-1", {}, "already saved"),
        ("Penta", {}, "not offering"),
        ("JE", {"dose_states": {}}, "Which JE dose"),
        ("covid", {}, "do not know the vaccine"),
    ],
)
def test_never_adds_a_dose_it_is_not_sure_of(order, dose, work, words):
    answer = order(f"add {dose}", add(dose), **work)
    assert answer["add"] == {} and words in answer["reply"]


def test_a_date_must_come_from_her_and_not_from_the_ai(order):
    made_up = use("change_doses", add=["PCV-2"], date_given="01/06/2026")
    assert order("add pcv2", made_up)["add"] == {}
    assert order("pcv2 was on 01/06/2026", made_up)["add"] == {"PCV-2": "2026-06-01"}
    late = use("change_doses", add=["MR-1"], date_given="31/12/2026")
    assert "after this session's date" in order("mr1 on 31/12/2026", late)["reply"]


def test_only_these_doses_leaves_the_others_out(order):
    answer = order("give only mr1", add("MR-1", nothing_else=True))
    assert (answer["add"], answer["leave_out"]) == ({"MR-1": SESSION}, ["PCV-1"])


@pytest.mark.parametrize(
    "said, named",
    [
        ("can you add mr1 je and vitamin A", {"mr", "je", "vita"}),
        ("MR-1, Hep B-0 aur OPV booster", {"mr", "hepb", "opv"}),
        ("vit a 1 and pentavalent", {"vita", "penta"}),
        ("remove the more recent one", set()),
    ],
)
def test_knows_which_vaccines_she_named(said, named):
    assert vaccines_in(said) == named


def test_the_ai_must_not_forget_a_vaccine_she_named():
    context = Context(Role.ANM, [], "", "sirf mr aur je do", date(2026, 12, 30), work=Work(**WORK))
    result = dispatch(context, ["change_doses"], "change_doses", '{"leave_out": ["PCV-1"]}')
    assert "She also named je, mr" in result["error"]


def test_answers_the_question_on_the_screen_or_stops(order):
    button = WORK["options"][0]
    assert order("keep the one in uwin", use("choose_button", button=button))["choose"] == button
    assert order("leave this child", use("stop_card"))["stop"] is True


def test_a_plain_answer_changes_nothing_and_numbers_are_hidden(order):
    question = "Which number, 5550010001? ID 1000 0000 0101"
    answer = order("why did you stop?", {"content": "The dates differ."}, question=question)
    assert answer["reply"] == "The dates differ."
    assert not (answer["add"] or answer["leave_out"] or answer["choose"] or answer["stop"])
    assert "5550010001" not in order.seen[-1] and "0000 0101" not in order.seen[-1]


def test_there_is_no_tool_that_saves(order):
    assert agents.AGENTS["helper"][1] == ["change_doses", "choose_button", "stop_card"]


def test_only_an_anm_can_give_orders(client, login):
    login("asha")
    body = {"text": "add mr1", "work": WORK}
    assert client.post("/api/anm/order", json=body).status_code == 403


def test_a_short_year_gets_20_in_front():
    assert read_day("14/06/26", None) == date(2026, 6, 14)
    assert read_day("31/02/26", None) is None
