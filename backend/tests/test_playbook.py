"""One test for each situation in docs/situations.md. All people here are made up."""

from datetime import date, timedelta
from pathlib import Path

import pytest

from app.playbook import Action, Answers, Card, Row, Screen, next_step

TODAY = date(2026, 7, 23)
BORN = date(2026, 2, 1)
OLD = date(2026, 3, 15)
PHONE = "5550010001"

# As in the tutorial: old doses, some without a date, and four doses given today.
OLD_DOSES = {"BCG": None, "OPV-0": BORN, "OPV-1": None, "OPV-2": None, "Penta-1": OLD}
TODAY_DOSES = {"OPV-3": TODAY, "PCV-1": TODAY, "Penta-2": TODAY}
OPEN = {code: "eligible" for code in TODAY_DOSES}

CHILD = Row(name="Kiran Demo", mobile=PHONE, type="Infant", id_last4="0101")
MOTHER = Row(name="Amita Demo", mobile=PHONE, type="Citizen", id_last4="0101", age_years=33)
AUNT = Row(name="Zoya Demo", mobile=PHONE, type="Citizen", id_last4="0109", age_years=40)
BABY = Row(name="Anjali Demo", mobile=PHONE, type="Infant", id_last4="0101", age_years=0)

CARD = Card(
    phone=PHONE,
    child_name="Kiran Demo",
    birth_date=BORN,
    gender="Female",
    mother_name="Amita Demo",
    village="DEMO TOLA 1",
    asha="5550020001-Asha Demo One",
    doses=OLD_DOSES | TODAY_DOSES,
)


def go(page, card=None, answers=None, **screen):
    """Ask for the next step. Only what differs from the normal case is given."""
    normal = {"site": "practice", "session_date": TODAY, "page": page}
    normal |= {"person_name": "Kiran Demo", "person_birth_date": BORN}
    screen = normal | screen
    return next_step(
        CARD.model_copy(update=card or {}), Answers(**(answers or {})), Screen(**screen)
    )


def with_status(status, row=CHILD):
    return row.model_copy(update={"status": status})


# ---------- Safety: these come before everything else ----------


@pytest.mark.parametrize(
    "screen, kind, words",
    [
        ({"site": "live"}, "stop", "switched off"),
        ({"page": "signed_out"}, "wait", "sign in"),
        ({"loading": True}, "wait", "loading"),
        ({"error": "Something went wrong"}, "stop", "Something went wrong"),
        ({"page": "unknown"}, "stop", "do not recognise"),
        ({"session_date": None}, "stop", "session's date"),
        ({"tries": 2}, "stop", "tried twice"),
    ],
)
def test_stops_when_the_page_is_not_normal(screen, kind, words):
    step = go(**({"page": "session"} | screen))
    assert step.kind == kind and words in step.message


def test_a_page_is_treated_as_live_unless_the_extension_says_otherwise():
    assert Screen(page="session").site == "live"


def test_the_agent_has_no_action_that_saves_or_removes_a_record():
    names = " ".join(Action)
    for word in ("submit", "save", "vaccinate", "verify", "undo", "reject", "confirm", "end", "all"):
        assert word not in names


# ---------- The card ----------


@pytest.mark.parametrize(
    "card, question, words",
    [
        ({"phone": "12345"}, "phone", "10-digit"),
        ({"phone": "100000000101"}, "phone", "10-digit"),  # an Aadhaar number by mistake
        ({"birth_date": None}, "birth_date", "date of birth"),
        ({"doses": {}}, "doses", "no doses"),
        ({"doses": {"OPV-9": OLD}}, "doses", "do not know"),
        ({"doses": {"BCG": BORN - timedelta(days=1)}}, "doses", "before the child was born"),
        ({"doses": {"BCG": TODAY + timedelta(days=1)}}, "doses", "after this session's date"),
        ({"doses": {"OPV-1": TODAY, "OPV-2": OLD}}, "doses", "not in order"),
    ],
)
def test_asks_about_a_problem_on_the_card_first(card, question, words):
    step = go("dashboard", card)
    assert (step.kind, step.question) == ("ask", question) and words in step.message


def test_a_pregnant_woman_is_left_to_the_anm_for_now():
    assert go("dashboard", {"kind": "pregnant_woman"}).kind == "stop"


# ---------- Finding the child ----------


def test_opens_the_session_then_searches_by_mobile():
    assert go("dashboard").action == Action.OPEN_SESSION
    assert go("dashboard", session_open=False).kind == "stop"
    step = go("session")
    assert (step.action, step.values) == (Action.SEARCH, {"Mobile Number": PHONE})
    assert go("session", slots_left=0).kind == "stop"


def test_searches_by_aadhaar_first_then_by_mobile():
    card = {"has_aadhaar": True}
    step = go("session", card)
    # The rules never hold the number itself. The extension types it.
    assert (step.action, step.values) == (Action.SEARCH, {"Aadhaar Card": None})
    for results in ([MOTHER], []):
        step = go("search_results", card, searched_for="Aadhaar Card", results=results)
        assert step.values == {"Mobile Number": PHONE}


def test_aadhaar_helps_when_the_mobile_number_is_missing_or_different():
    seen = {"searched_for": "Aadhaar Card", "results": [MOTHER]}
    missing = {"has_aadhaar": True, "phone": ""}
    assert go("session", missing).action == Action.SEARCH
    assert go("search_results", missing, **seen).options == [PHONE]
    assert go("search_results", missing, searched_for="Aadhaar Card").question == "phone"
    assert go("registration", missing).question == "phone"

    other = {"has_aadhaar": True, "phone": "5550019999"}
    step = go("search_results", other, **seen)
    assert (step.question, step.options) == ("phone_ok", [PHONE, "5550019999"])
    step = go("search_results", other, {"phone_ok": True}, **seen)
    assert step.values == {"Mobile Number": "5550019999"}


@pytest.mark.parametrize(
    "results, words, first_option",
    [
        ([MOTHER, CHILD], "I found Kiran Demo", CHILD.key),
        ([MOTHER, CHILD.model_copy(update={"name": "Kiren Demo"})], "I found", "Kiren Demo|0101"),
        ([CHILD, CHILD.model_copy(update={"name": "Kirat Demo"})], "2 children", CHILD.key),
        ([MOTHER, CHILD.model_copy(update={"name": "Zoya"})], "other children", "Zoya|0101"),
    ],
)
def test_always_asks_which_child_it_is(results, words, first_option):
    step = go("search_results", searched_for=PHONE, results=results)
    assert step.kind == "ask" and words in step.message
    assert step.options[0] == first_option
    assert MOTHER.key not in step.options


@pytest.mark.parametrize(
    "results, question, words",
    [
        ([], "register_family", ["❌ Mother: Amita Demo", "❌ Child: Kiran Demo", "mother first"]),
        ([MOTHER], "register_child", ["✅ Mother: Amita Demo", "❌ Child", "only the child"]),
        ([AUNT], "register_child", ["Already on this number: Zoya Demo", "who the guardian is"]),
    ],
)
def test_shows_who_was_found_and_the_plan(results, question, words):
    step = go("search_results", searched_for=PHONE, results=results)
    assert step.question == question
    assert all(word in step.message for word in words)
    assert step.options == ["Yes, start", "Try another phone number"]


def test_shows_the_plan_when_none_of_the_children_is_right():
    seen = {"searched_for": PHONE, "results": [MOTHER, CHILD]}
    assert "None of these children" in go("search_results", **seen).options
    step = go("search_results", answers={"not_listed": True}, **seen)
    assert step.question == "register_child"


def test_looks_at_the_mothers_own_number_before_registering_anyone():
    answers = {"mother": MOTHER.model_copy(update={"mobile": "5550019999"})}
    step = go("search_results", answers=answers, searched_for=PHONE, results=[])
    assert (step.question, step.options[0]) == ("phone_ok", "5550019999")


def test_shows_how_far_the_registration_is():
    family = NEW | {"parent_is_new": True}
    seen = {"form": PHONE_FILLED}
    assert go("registration", answers=family, **seen).progress == "Step 1 of 3: Mother"
    seen["members"] = [MOTHER]
    assert go("registration", answers=family, **seen).progress == "Step 2 of 3: Child"
    assert go("vaccination", answers=family).progress == "Step 3 of 3: Vaccines"
    assert go("registration", answers=NEW, **seen).progress == "Step 1 of 2: Child"
    assert go("vaccination").progress == ""


def test_finds_a_baby_without_a_name_by_the_mothers_name():
    baby = CHILD.model_copy(update={"name": "Baby of Amita Demo"})
    step = go("search_results", {"child_name": ""}, searched_for=PHONE, results=[baby])
    assert "I found Baby of Amita Demo" in step.message


def test_adds_the_chosen_child_once():
    chosen = {"child_key": CHILD.key}
    seen = {"searched_for": PHONE, "results": [MOTHER, CHILD]}
    assert go("search_results", answers=chosen, **seen).action == Action.ADD_TO_SESSION
    already = go("search_results", answers=chosen, session_rows=[with_status("Scheduled")], **seen)
    assert already.action == Action.CLEAR_SEARCH
    assert go("confirm_mobile").values == {"Mobile Number": PHONE}


def test_a_different_name_needs_a_second_yes():
    # Twins have the same birth date, so the name is the only warning.
    answers = {"child_key": "Kirat Demo|0101"}
    for page in ("search_results", "vaccination", "review_current"):
        step = go(page, answers=answers)
        assert step.question == "different_name_ok" and "twin" in step.message
    twin = CHILD.model_copy(update={"name": "Kirat Demo"})
    step = go("search_results", answers=answers | {"different_name_ok": True}, results=[twin])
    assert step.action == Action.ADD_TO_SESSION


def test_lets_the_anm_choose_when_two_rows_look_the_same():
    step = go("search_results", answers={"child_key": CHILD.key}, results=[CHILD, CHILD])
    assert step.kind == "wait"


@pytest.mark.parametrize(
    "status, kind",
    [("Scheduled", "act"), ("Verified", "act"), ("Vaccinated", "stop"), ("Rejected", "stop")],
)
def test_continues_from_where_the_child_is_in_the_session(status, kind):
    step = go("session", answers={"child_key": CHILD.key}, session_rows=[with_status(status)])
    assert step.kind == kind


# ---------- Registration ----------

NEW = {"child_is_new": True}
PHONE_FILLED = {"Mobile Number": PHONE, "Confirm Mobile Number": PHONE}
ADULT = {"Year of Birth": "1993", "Type of Category": "Citizen/Guardian"}


def test_registers_the_parent_before_the_child():
    assert go("session", answers=NEW).action == Action.OPEN_REGISTRATION
    assert go("registration", answers=NEW).values == PHONE_FILLED
    step = go("registration", answers=NEW, form=PHONE_FILLED)
    assert step.question == "parent_birth_year"

    answers = NEW | {"parent_birth_year": "1993"}
    step = go("registration", answers=answers, form=PHONE_FILLED)
    assert step.values == ADULT
    step = go("registration", answers=answers, form=PHONE_FILLED | ADULT)
    assert step.values == {"Full Name": "Amita Demo", "Gender": "Female"}
    # Without an Aadhaar number on the card, the ANM enters the photo ID.
    step = go("registration", answers=answers, form=PHONE_FILLED | ADULT | step.values)
    assert step.kind == "wait" and "type its number" in step.message


def test_fills_the_mothers_aadhaar_from_the_card():
    card = {"has_aadhaar": True}
    answers = NEW | {"parent_birth_year": "1993"}
    form = PHONE_FILLED | ADULT
    values = go("registration", card, answers, form=form).values
    assert values["Photo ID Type"] == "Aadhaar Card"
    assert values["Photo ID Number"] is None  # the extension puts the number in
    form |= values | {"Photo ID Number": ""}
    assert go("registration", card, answers, form=form).kind == "act"
    form["Photo ID Number"] = "Filled"
    step = go("registration", card, answers, form=form)
    assert step.kind == "wait" and "press Submit" in step.message


def test_never_uses_the_childs_birth_date_for_the_mother():
    answers = NEW | {"parent_birth_year": "1993"}
    form = PHONE_FILLED | ADULT | {"Date of Birth": "01/01/1993", "PVTG": ""}
    assert go("registration", answers=answers, form=form).question == "parent_birth_date"
    answers["parent_birth_date"] = "1993-04-05"
    assert go("registration", answers=answers, form=form).question == "pvtg"
    answers["pvtg"] = "No"
    values = go("registration", answers=answers, form=form).values
    assert (values["Date of Birth"], values["PVTG"]) == ("05/04/1993", "No")


def test_a_mother_found_by_aadhaar_is_never_registered_again():
    # She is in U-WIN with another number, and the card's number found nobody.
    found = MOTHER.model_copy(update={"mobile": "5550019999"})
    step = go("registration", answers=NEW | {"mother": found}, form=PHONE_FILLED)
    assert (step.question, step.options) == ("phone_ok", ["5550019999"])
    # "Not in this list" is not offered, even if her name cannot be matched.
    answers = NEW | {"mother": MOTHER, "parent_is_new": True}
    step = go("registration", answers=answers, form=PHONE_FILLED, members=[AUNT])
    assert (step.question, step.options) == ("guardian_key", [AUNT.key])


def test_does_not_ask_about_the_guardian_when_the_mother_is_known():
    seen = {"form": PHONE_FILLED, "members": [AUNT, MOTHER, BABY]}
    values = go("registration", answers=NEW | {"pvtg": "No"}, **seen).values
    assert values["Select Primary Guardian"] == MOTHER.key
    assert values["Relationship of child to Guardian"] == "Mother"
    # Aadhaar is surer than the spelling on the card.
    answers = NEW | {"pvtg": "No", "mother": MOTHER}
    values = go("registration", {"mother_name": "Amitha Demo"}, answers, **seen).values
    assert values["Select Primary Guardian"] == MOTHER.key


def test_asks_for_the_guardian_only_when_unsure_and_offers_only_adults():
    step = go("registration", answers=NEW, form=PHONE_FILLED, members=[AUNT, BABY])
    assert step.options == [AUNT.key, "Not in this list"]


def test_stops_when_two_possible_guardians_look_the_same():
    step = go("registration", answers=NEW, form=PHONE_FILLED, members=[MOTHER, MOTHER])
    assert step.kind == "stop" and "look the same" in step.message


def test_does_not_register_the_same_parent_twice():
    answers = NEW | {"parent_is_new": True, "parent_birth_year": "1993"}
    step = go("registration", answers=answers, form=PHONE_FILLED, members=[MOTHER])
    assert step.question == "pvtg"  # it has moved on to the child
    # Two women with her name: the ANM chooses, but cannot add her a third time.
    twice = [MOTHER, MOTHER.model_copy(update={"id_last4": "0108"})]
    step = go("registration", answers=answers, form=PHONE_FILLED, members=twice)
    assert step.options == [row.key for row in twice]


def test_registers_the_child_with_the_real_birth_date():
    answers = NEW | {"guardian_key": MOTHER.key}
    seen = {"members": [MOTHER], "form": PHONE_FILLED}
    assert go("registration", answers=answers, **seen).question == "guardian_is_mother"
    answers["guardian_is_mother"] = True
    assert go("registration", answers=answers, **seen).question == "pvtg"
    answers["pvtg"] = "No"
    assert go("registration", {"gender": ""}, answers, **seen).question == "gender"
    assert go("registration", {"child_name": ""}, answers, **seen).question == "child_name"

    values = go("registration", answers=answers, **seen).values
    assert values["Date of Birth"] == "01/02/2026"
    assert values["Type of Category"] == "Infant"
    assert "Photo ID Type" not in values  # U-WIN copies it from the guardian

    # U-WIN's own 1 January must be replaced before the ANM is asked to submit.
    form = PHONE_FILLED | values
    wrong_date = form | {"Date of Birth": "01/01/2026"}
    assert go("registration", answers=answers, members=[MOTHER], form=wrong_date).kind == "act"
    assert go("registration", answers=answers, members=[MOTHER], form=form).kind == "wait"


def test_stops_registration_that_cannot_or_should_not_happen():
    assert go("registration", form=PHONE_FILLED, members=[MOTHER] * 10).kind == "stop"
    step = go("registration", answers=NEW, form=PHONE_FILLED, members=[MOTHER, CHILD])
    assert "already registered" in step.message


def test_finds_the_new_child_but_not_another_familys_child_with_the_same_name():
    mine = go("session", answers=NEW, session_rows=[with_status("Scheduled")])
    assert mine.action == Action.OPEN_PERSON
    other = with_status("Scheduled").model_copy(update={"mobile": "5550019999"})
    assert go("session", answers=NEW, session_rows=[other]).action == Action.OPEN_REGISTRATION


# ---------- Verification ----------


def test_skips_the_otp_but_never_ticks_the_statement():
    assert go("verify_id").action == Action.CONTINUE
    assert go("verify_details").action == Action.SKIP_OTP
    form = {"OTP skipped": "Yes"}
    step = go("verify_details", form=form)
    assert step.kind == "wait" and "cannot tick" in step.message
    form["OTP not received"] = "Yes"
    step = go("verify_details", form=form)
    assert step.values == {"Select Authentication Type": "Year Of Birth", "Year of Birth": "2026"}
    assert "Verify & Continue" in go("verify_details", form=form | step.values).message


def test_asks_about_counselling_only_when_u_win_asks():
    form = {"Whether Counselling has been done?": ""}
    assert go("verify_details", form=form).question == "counselled"
    step = go("verify_details", answers={"counselled": "Yes"}, form=form)
    assert step.values == {"Whether Counselling has been done?": "Yes"}


@pytest.mark.parametrize("page", ["verified", "vaccination", "vaccinated"])
@pytest.mark.parametrize(
    "person", [{"person_name": "Someone Else"}, {"person_birth_date": BORN + timedelta(days=1)}]
)
def test_stops_if_the_wrong_child_is_open(page, person):
    assert go(page, **person).kind == "stop"


@pytest.mark.parametrize("page", ["verify_details", "vaccination", "vaccinated"])
def test_stops_if_it_cannot_read_whose_record_is_open(page):
    assert "cannot read whose" in go(page, person_name="").message
    assert go("vaccination", person_birth_date=None).kind == "stop"


# ---------- Vaccination ----------


def test_enters_older_doses_before_todays():
    assert go("vaccination").values == {"tab": "previous"}
    step = go("vaccination", tab="previous")
    assert step.action == Action.TICK_DOSES
    assert set(step.values) == set(OLD_DOSES)  # today's doses are left for Current
    assert step.values["BCG"] is None and step.values["Penta-1"] == "15/03/2026"
    assert go("vaccination", tab="previous", ticked=OLD_DOSES).kind == "wait"


def test_enters_only_todays_doses_that_are_on_the_card():
    seen = {"saved": OLD_DOSES, "dose_states": OPEN | {"RVV-3": "eligible"}}
    assert go("vaccination", tab="previous", **seen).values == {"tab": "current"}
    assert set(go("vaccination", **seen).values) == set(TODAY_DOSES)
    step = go("vaccination", ticked=TODAY_DOSES, **seen)
    assert step.kind == "wait" and "RVV-3" in step.message


def test_stops_if_an_extra_dose_is_ticked():
    ticked = TODAY_DOSES | {"RVV-3": TODAY}
    step = go("vaccination", saved=OLD_DOSES, dose_states=OPEN, ticked=ticked)
    assert step.kind == "stop" and "RVV-3" in step.message


@pytest.mark.parametrize(
    "card, answers, question",
    [
        ({}, {}, "outside_village"),
        ({"village": ""}, {"outside_village": False}, "village"),
        ({"asha": ""}, {"outside_village": False}, "asha"),
    ],
)
def test_asks_for_the_village_and_asha(card, answers, question):
    seen = {"saved": OLD_DOSES, "dose_states": OPEN, "asks_village": True}
    assert go("vaccination", card, answers, **seen).question == question


def test_chooses_the_village_or_tags_the_session_site():
    seen = {"saved": OLD_DOSES, "dose_states": OPEN, "asks_village": True}
    step = go("vaccination", answers={"outside_village": False}, **seen)
    assert step.values == {"LGD Village": CARD.village, "Asha": CARD.asha}
    step = go("vaccination", answers={"outside_village": True}, **seen)
    assert step.action == Action.TAG_TO_SESSION_SITE
    step = go("vaccination", form={"Tag To Session Site": "Yes"}, **seen)
    assert step.action == Action.TICK_DOSES


def test_asks_when_u_win_does_not_accept_a_dose_today():
    seen = {"saved": OLD_DOSES, "dose_states": OPEN | {"Penta-2": "upcoming"}}
    step = go("vaccination", **seen)
    assert step.question == "leave_out" and "Penta-2" in step.message
    step = go("vaccination", answers={"leave_out": ["Penta-2"]}, **seen)
    assert set(step.values) == {"OPV-3", "PCV-1"}


def test_asks_about_a_missing_dose_in_between():
    step = go("vaccination", {"doses": {"OPV-2": OLD}})
    assert step.kind == "ask" and "not OPV-1" in step.message
    assert go("vaccination", {"doses": {"OPV-2": OLD}}, saved={"OPV-1": BORN}).kind == "act"


def test_never_changes_a_saved_date():
    step = go("vaccination", saved={"Penta-1": OLD + timedelta(days=1)})
    assert step.kind == "stop" and "will not change it" in step.message


def test_does_not_enter_a_card_twice():
    assert go("vaccination", saved=CARD.doses).kind == "done"


def test_after_undo_only_the_missing_doses_are_filled():
    # Whether U-WIN keeps the older doses or not, the agent looks and fills what is missing.
    kept = go("vaccination", saved=OLD_DOSES, dose_states=OPEN)
    assert set(kept.values) == set(TODAY_DOSES)
    assert set(go("vaccination", tab="previous").values) == set(OLD_DOSES)


# ---------- Review and reading back ----------


@pytest.mark.parametrize(
    "page, saved, doses, button",
    [
        ("review_previous", {}, OLD_DOSES, "Submit"),
        ("review_current", OLD_DOSES, TODAY_DOSES, "Vaccinate Member"),
    ],
)
def test_review_must_match_before_the_anm_is_asked_to_press(page, saved, doses, button):
    assert button in go(page, saved=saved, review=doses).message
    assert go(page, saved=saved, review=doses).kind == "wait"
    assert go(page, saved=saved, review={**doses, "MR-1": TODAY}).kind == "stop"
    assert go(page, saved=saved, review={}).kind == "stop"


def test_done_only_after_the_saved_record_matches():
    assert go("vaccinated", review=TODAY_DOSES).kind == "done"
    assert go("vaccinated", review={}).kind == "stop"
    wrong_date = {code: OLD for code in TODAY_DOSES}
    assert "Undo" in go("vaccinated", review=wrong_date).message
    assert go("vaccinated", {"doses": OLD_DOSES}, review={}).kind == "stop"


def test_the_report_names_doses_whose_dates_are_hidden():
    step = go("vaccinated", review=TODAY_DOSES, greyed_out=["BCG", "MR-1"])
    assert "closed BCG, so I could not check" in step.message


def test_the_report_names_doses_that_were_left_out():
    review = {"OPV-3": TODAY, "PCV-1": TODAY}
    step = go("vaccinated", answers={"leave_out": ["Penta-2"]}, review=review)
    assert step.kind == "done" and "Not entered: Penta-2" in step.message


# ---------- The web address and the labels ----------


def test_only_the_anm_can_ask_for_a_step(client, login):
    body = {
        "card": CARD.model_dump(mode="json"),
        "answers": {},
        "screen": {"page": "session", "site": "practice", "session_date": "2026-07-23"},
    }
    assert client.post("/api/anm/next-step", json=body).status_code == 401
    login("asha")
    assert client.post("/api/anm/next-step", json=body).status_code == 403
    login("anm")
    assert client.post("/api/anm/next-step", json=body).json()["action"] == "search"


def test_every_box_name_exists_on_the_practice_site():
    answers = NEW | {"guardian_key": MOTHER.key, "guardian_is_mother": True, "pvtg": "No"}
    details = {"birth_weight": "2.5", "father_name": "Arjun Demo"}
    labels = set(PHONE_FILLED) | {"Select Authentication Type", "LGD Village", "Asha"}
    labels |= set(go("registration", details, answers, form=PHONE_FILLED).values)
    source = Path(__file__).parents[2] / "mock-uwin" / "src"
    page = "".join(file.read_text(encoding="utf-8") for file in source.glob("*.tsx"))
    assert [label for label in labels if label not in page] == []
