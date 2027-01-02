"""One test for each situation in docs/situations.md. All people here are made up."""

from datetime import date, timedelta
from pathlib import Path

import pytest

from app.playbook import LIVE_PAGES, Action, Answers, Card, Page, Row, Screen, next_step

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


def go(page, card=None, answers=None, live_allowed=False, **screen):
    """Ask for the next step. Only what differs from the normal case is given."""
    normal = {"site": "practice", "session_date": TODAY, "page": page}
    normal |= {"person_name": "Kiran Demo", "person_birth_date": BORN}
    screen = normal | screen
    return next_step(
        CARD.model_copy(update=card or {}), Answers(**(answers or {})), Screen(**screen), live_allowed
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


def test_on_the_real_site_she_does_only_what_was_watched_there():
    live = {"site": "live", "live_allowed": True}
    chosen = {"child_key": CHILD.key}
    assert go("session", **live).action == Action.SEARCH
    seen = {"searched_for": PHONE, "results": [CHILD]}
    assert go("search_results", **live, **seen).action == Action.ADD_TO_SESSION  # one match
    assert go("search_results", None, chosen, **live, **seen).action == Action.ADD_TO_SESSION
    assert go("confirm_mobile", None, chosen, **live).action == Action.RETYPE_MOBILE

    # Then the child's record, up to the buttons that only the ANM may press.
    added = {"session_rows": [with_status("Scheduled")]}
    assert go("session", None, chosen, **live, **added).action == Action.OPEN_PERSON
    assert go("verify_id", None, chosen, **live).action == Action.CONTINUE
    assert go("verify_details", None, chosen, **live).action == Action.SKIP_OTP
    step = go("verify_details", None, chosen, **live, form={"OTP skipped": "Yes"})
    assert step.action == Action.TICK_OTP_BOX
    step = go("vaccination", None, chosen, **live, tab="previous")
    assert step.action == Action.TICK_DOSES and list(step.values) == list(OLD_DOSES)

    # The village questions and the registration form were never seen there.
    doses = {"saved": OLD_DOSES, "dose_states": OPEN}
    step = go("vaccination", None, chosen, **live, **doses, asks_village=True)
    assert step.kind == "stop" and "village" in step.message
    step = go("session", None, {"child_is_new": True, "parent_is_new": True}, **live)
    assert step.kind == "stop" and "register the family yourself" in step.message


@pytest.mark.parametrize("page", [page for page in Page if page not in LIVE_PAGES])
def test_every_other_page_of_the_real_site_is_left_to_the_anm(page):
    step = go(page, None, {"child_key": CHILD.key}, site="live", live_allowed=True)
    assert step.kind in ("stop", "wait") and step.action is None


@pytest.mark.parametrize("session", [TODAY, OLD, date(2020, 1, 31), date(2090, 1, 31)])
def test_only_the_sessions_date_decides_which_doses_belong_to_it(session):
    card = {
        "birth_date": session - timedelta(weeks=20),
        "doses": {"Penta-1": session - timedelta(days=1), "Penta-2": session},
    }
    seen = {"session_date": session, "person_birth_date": card["birth_date"]}
    step = go("vaccination", card, tab="previous", dose_states={"Penta-2": "eligible"}, **seen)
    assert list(step.values) == ["Penta-1"]

    # The real site gives the same answer.
    live = {"site": "live", "live_allowed": True, "dose_states": {"Penta-2": "eligible"}}
    step = go("vaccination", card, tab="previous", **live, **seen)
    assert list(step.values) == ["Penta-1"]


def test_the_agent_has_no_action_that_saves_or_removes_a_record():
    names = " ".join(Action)
    for word in ("submit", "save", "vaccinate", "verify", "undo", "reject", "confirm", "end"):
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
        ([MOTHER, CHILD.model_copy(update={"name": "Kiren Demo"})], "I found", "Kiren Demo|0101"),
        ([CHILD, CHILD.model_copy(update={"id_last4": "0102"})], "2 children", CHILD.key),
        ([MOTHER, CHILD.model_copy(update={"name": "Zoya"})], "other children", "Zoya|0101"),
    ],
)
def test_asks_which_child_it_is_unless_exactly_one_name_matches(results, words, first_option):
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


def test_checks_the_childs_name_in_the_aadhaar_results_first():
    # The whole family is there, with another phone number than the card's.
    family = [row.model_copy(update={"mobile": "5550019999"}) for row in (MOTHER, BABY, CHILD)]
    family[2].name = "Kiron Demo"
    seen = {"searched_for": "Aadhaar Card", "results": family}
    step = go("search_results", **seen)
    assert step.question == "aadhaar_child" and "but the card says Kiran Demo" in step.message
    assert step.options[0] == family[2].key and "None of these" in step.options[-1]

    # Her yes adds that child. Her no goes on to the mobile number, as before.
    chosen = {"child_key": family[2].key, "different_name_ok": True}
    step = go("search_results", answers=chosen, **seen)
    assert (step.action, step.values) == (Action.ADD_TO_SESSION, {"person": family[2].key})
    assert go("search_results", None, {"not_in_aadhaar": True}, **seen).question == "phone_ok"


def test_a_brother_or_sister_in_the_aadhaar_results_is_not_offered_as_the_child():
    seen = {"searched_for": "Aadhaar Card", "results": [MOTHER, BABY]}
    assert go("search_results", **seen).action == Action.SEARCH


def test_shows_the_plan_when_none_of_the_children_is_right():
    seen = {"searched_for": PHONE, "results": [MOTHER, CHILD, CHILD]}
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
    # U-WIN's own number counts, if it is not the one on the card.
    moved = CHILD.model_copy(update={"mobile": "5550019999"})
    step = go("confirm_mobile", answers=chosen, results=[moved])
    assert step.values == {"Mobile Number": "5550019999"}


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
    values = go("registration", answers=NEW, **seen).values
    assert values["Select Primary Guardian"] == MOTHER.key
    assert values["Relationship of child to Guardian"] == "Mother"
    # Aadhaar is surer than the spelling on the card.
    answers = NEW | {"mother": MOTHER}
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
    assert step.values["Full Name"] == CARD.child_name  # it has moved on to the child
    # Two women with her name: the ANM chooses, but cannot add her a third time.
    twice = [MOTHER, MOTHER.model_copy(update={"id_last4": "0108"})]
    step = go("registration", answers=answers, form=PHONE_FILLED, members=twice)
    assert step.options == [row.key for row in twice]


def test_registers_the_child_with_the_real_birth_date():
    answers = NEW | {"guardian_key": MOTHER.key}
    seen = {"members": [MOTHER], "form": PHONE_FILLED}
    assert go("registration", answers=answers, **seen).question == "guardian_is_mother"
    answers["guardian_is_mother"] = True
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
    assert go("verify_details", form=form).action == Action.TICK_OTP_BOX
    # The ANM took the tick away, because the OTP came. It is not ticked again.
    step = go("verify_details", answers={"otp_ticked": True}, form=form)
    assert step.kind == "wait" and "You unticked" in step.message
    form["OTP not received"] = "Yes"
    step = go("verify_details", form=form)
    assert step.values == {"Select Authentication Type": "Year Of Birth", "Year of Birth": "2026"}
    assert "Verify & Continue" in go("verify_details", form=form | step.values).message


def test_hb_and_counselling_are_skipped_without_a_question():
    form = {"Date Of Hb Testing": "", "Hb Value (g/dL)": "", "Whether Counselling has been done?": ""}
    assert go("verify_details", form=form).action == Action.SKIP_OTP
    form |= {"OTP skipped": "Yes", "OTP not received": "Yes"}
    step = go("verify_details", form=form)
    assert step.values == {"Select Authentication Type": "Year Of Birth", "Year of Birth": "2026"}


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


def test_an_eligible_dose_that_is_not_on_the_card_is_ticked_only_after_her_yes():
    seen = {"saved": OLD_DOSES, "dose_states": OPEN | {"RVV-3": "eligible"}}
    step = go("vaccination", tab="previous", **seen)
    assert step.question == "only_card" and list(step.values) == ["RVV-3"]
    # No: only the card's doses, one by one.
    no = {"only_card": True}
    assert go("vaccination", None, no, tab="previous", **seen).values == {"tab": "current"}
    step = go("vaccination", None, no, **seen)
    assert step.action == Action.TICK_DOSES and set(step.values) == set(TODAY_DOSES)
    step = go("vaccination", None, no, ticked=TODAY_DOSES, **seen)
    assert step.kind == "wait" and "not given: RVV-3" in step.message
    # Yes: the extension has written it on the card, so everything is ticked together.
    seen["saved"] = OLD_DOSES | {"RVV-1": OLD - timedelta(days=30), "RVV-2": OLD}
    step = go("vaccination", {"doses": CARD.doses | {"RVV-3": TODAY}}, **seen)
    assert step.action == Action.TICK_ALL_ELIGIBLE and "RVV-3" in step.values


def test_select_all_is_not_used_when_she_left_out_an_eligible_dose():
    step = go("vaccination", None, {"leave_out": ["PCV-1"]}, saved=OLD_DOSES, dose_states=OPEN)
    assert step.action == Action.TICK_DOSES and set(step.values) == {"OPV-3", "Penta-2"}


def test_asks_about_eligible_doses_even_if_the_card_has_nothing_new():
    seen = {"saved": CARD.doses, "dose_states": {"RVV-1": "eligible"}}
    assert go("vaccination", **seen).question == "only_card"
    assert go("vaccination", None, {"only_card": True}, **seen).kind == "done"


def test_stops_if_an_extra_dose_is_ticked():
    ticked = TODAY_DOSES | {"RVV-3": TODAY}
    step = go("vaccination", saved=OLD_DOSES, dose_states=OPEN, ticked=ticked)
    assert step.kind == "stop" and "RVV-3" in step.message


@pytest.mark.parametrize(
    "card, answers, question",
    [
        ({}, {}, "outside_village"),
        ({"village": ""}, {"outside_village": False}, "village"),
    ],
)
def test_asks_for_the_village_and_asha(card, answers, question):
    seen = {"saved": OLD_DOSES, "dose_states": OPEN, "asks_village": True}
    assert go("vaccination", card, answers, **seen).question == question


def test_chooses_the_village_or_tags_the_session_site():
    seen = {"saved": OLD_DOSES, "dose_states": OPEN, "asks_village": True}
    step = go("vaccination", answers={"outside_village": False}, **seen)
    assert step.values == {"LGD Village": CARD.village, "Asha": CARD.asha}
    # U-WIN lists the ASHAs only after the village is chosen, so that comes first.
    answers = {"outside_village": False}
    village = {"LGD Village": CARD.village}
    assert go("vaccination", {"asha": ""}, answers, **seen).values == village
    assert go("vaccination", {"asha": ""}, answers, form=village, **seen).question == "asha"
    step = go("vaccination", answers={"outside_village": True}, **seen)
    assert step.action == Action.TAG_TO_SESSION_SITE
    step = go("vaccination", form={"Tag To Session Site": "Yes"}, **seen)
    assert step.action == Action.TICK_ALL_ELIGIBLE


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
    saved = {"Penta-1": OLD + timedelta(days=1), "OPV-0": BORN}
    step = go("vaccination", saved=saved)
    assert step.question == "keep_saved" and list(step.values) == ["Penta-1"]
    assert "U-WIN has 16/03/2026, the card says 15/03/2026" in step.message
    # After her yes, the other doses go on, and this one is not touched.
    step = go("vaccination", None, {"keep_saved": ["Penta-1"]}, tab="previous", saved=saved)
    assert step.action == Action.TICK_DOSES and "Penta-1" not in step.values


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


def test_pvtg_is_always_no_unless_the_anm_changes_it():
    form = dict(PHONE_FILLED)
    seen = {"members": [MOTHER], "answers": NEW}
    values = go("registration", form=form, **seen).values
    assert values["PVTG"] == "No"
    step = go("registration", form=form | values, **seen)
    assert step.kind == "wait" and "No for PVTG" in step.message
    # She changes it to Yes, and it is not changed back.
    step = go("registration", form=form | values | {"PVTG": "Yes"}, **seen)
    assert step.kind == "wait" and "PVTG" not in step.message


def test_every_box_name_exists_on_the_practice_site():
    answers = NEW | {"guardian_key": MOTHER.key, "guardian_is_mother": True}
    labels = set(PHONE_FILLED) | {"Select Authentication Type", "LGD Village", "Asha"}
    labels |= set(go("registration", answers=answers, form=PHONE_FILLED).values)
    source = Path(__file__).parents[2] / "mock-uwin" / "src"
    page = "".join(file.read_text(encoding="utf-8") for file in source.glob("*.tsx"))
    assert [label for label in labels if label not in page] == []


# ---------- What the ANM explained on 31 December 2026 ----------


@pytest.mark.parametrize(
    "on_card, in_uwin",
    [("Kiran", "Kiran Demo"), ("kiran", "KIRAN DEVI DEMO"), ("Kiran Demo", "Kiran")],
)
def test_a_first_name_is_enough_to_go_on(on_card, in_uwin):
    child = CHILD.model_copy(update={"name": in_uwin})
    seen = {"searched_for": PHONE, "results": [MOTHER, child]}
    step = go("search_results", {"child_name": on_card}, **seen)
    assert "first name matches" in step.message
    assert (step.action, step.child_key) == (Action.ADD_TO_SESSION, child.key)
    # The name is not questioned later either.
    step = go("search_results", {"child_name": on_card}, {"child_key": child.key}, **seen)
    assert step.action == Action.ADD_TO_SESSION


@pytest.mark.parametrize("searched_for", ["Aadhaar Card", PHONE])
def test_one_child_with_the_cards_name_needs_no_tap(searched_for):
    brother = CHILD.model_copy(update={"name": "Rohit Demo", "id_last4": "0102"})
    seen = {"searched_for": searched_for, "results": [MOTHER, brother, CHILD]}
    step = go("search_results", **seen)
    assert (step.action, step.child_key) == (Action.ADD_TO_SESSION, CHILD.key)
    assert step.values == {"person": CHILD.key} and "I found Kiran Demo" in step.message
    # Already in the session: it is opened from there, and not added twice.
    step = go("search_results", session_rows=[with_status("Scheduled")], **seen)
    assert (step.action, step.child_key) == (Action.CLEAR_SEARCH, CHILD.key)
    assert go("search_results", slots_left=0, **seen).kind == "stop"


def test_she_chooses_the_child_herself_after_a_wrong_birth_date_or_her_own_no():
    wrong = go("vaccination", person_birth_date=BORN + timedelta(days=1))
    assert (wrong.kind, wrong.question) == ("stop", "wrong_child")
    seen = {"searched_for": PHONE, "results": [MOTHER, CHILD]}
    for answers in ({"wrong_child": True}, {"not_in_aadhaar": True}):
        step = go("search_results", answers=answers, **seen)
        assert step.question == "child_key" and "None of these children" in step.options


def test_two_children_with_the_same_first_name_are_both_shown():
    twins = [CHILD, CHILD.model_copy(update={"name": "Kiran Devi", "id_last4": "0103"})]
    step = go("search_results", {"child_name": "Kiran"}, searched_for=PHONE, results=twins)
    assert "2 children" in step.message and twins[1].key in step.options


def test_the_same_last_name_alone_is_not_a_match():
    """Everyone in a family can have it."""
    brother = CHILD.model_copy(update={"name": "Rohan Demo"})
    step = go("search_results", {"child_name": "Demo"}, searched_for=PHONE, results=[brother])
    assert "did not find" in step.message


def test_a_mother_with_only_a_first_name_is_not_registered_twice():
    step = go("search_results", {"mother_name": "Amita"}, searched_for=PHONE, results=[MOTHER])
    assert step.question == "register_child" and "Only the mother" in step.message


def test_an_old_dose_missing_in_uwin_is_added_with_the_cards_date():
    seen = {"tab": "previous", "saved": {"BCG": None, "OPV-0": BORN}, "greyed_out": ["BCG"]}
    step = go("vaccination", {"doses": {"BCG": BORN, "OPV-0": BORN, "Penta-1": OLD}}, **seen)
    assert step.values == {"Penta-1": "15/03/2026"}


def test_a_closed_dose_without_a_date_is_not_taken_as_given():
    card = {"doses": {"Vit A-1": OLD, "PCV-Booster": OLD}}
    saved = {"PCV-1": BORN, "PCV-2": BORN}
    step = go("vaccination", card, tab="previous", saved=saved, closed=["PCV-Booster"])
    assert step.question == "leave_out" and step.options[0] == "Leave out PCV-Booster"
    # After she leaves it out, the other doses go on.
    left = {"leave_out": ["PCV-Booster"]}
    step = go("vaccination", card, left, tab="previous", saved=saved, closed=["PCV-Booster"])
    assert list(step.values) == ["Vit A-1"]


def test_a_dose_that_opens_after_the_one_before_it_is_not_a_problem():
    card = {"doses": {"Vit A-1": BORN, "Vit A-2": OLD}}
    step = go("vaccination", card, tab="previous", closed=["Vit A-2"])
    assert list(step.values) == ["Vit A-1", "Vit A-2"]


def test_the_success_page_of_older_doses_is_not_mistaken_for_a_wrong_record():
    step = go("vaccinated", review=OLD_DOSES)
    assert step.kind == "stop" and "Still to enter: OPV-3" in step.message
    assert "Undo" not in step.message
    assert go("vaccinated", {"doses": OLD_DOSES}, review=OLD_DOSES).kind == "done"


# ---------- Names: the ANM's own rule ----------


@pytest.mark.parametrize(
    "in_uwin, on_card, valid",
    [
        ("Kiran Kumari", "Kiran", True),
        ("Kiran Kumari", "KIRAN", True),
        ("Kiran Kumari", "kiran", True),
        ("Kiran Kumari", "KiRaN", True),
        ("Kiran Kumari", "  Kiran ", True),
        ("Rahul Sharma", "RAHUL", True),
        ("Priya Singh", "Priya", True),
        ("Amit Kumar", "Amit Kumar", True),
        ("Kiran Kumari", "Riya", False),
        ("Kiran Kumari", "Kir", False),
        ("Kiran Kumari", "Kumari", False),
    ],
)
def test_a_first_name_on_the_card_is_enough(in_uwin, on_card, valid):
    card = {"child_name": on_card}
    row = CHILD.model_copy(update={"name": in_uwin, "status": "Scheduled"})
    # Chosen from the search results: no second question about the name.
    asked = go("session", card, {"child_key": row.key}, session_rows=[row])
    assert (asked.action == Action.OPEN_PERSON) == valid
    assert (asked.question == "different_name_ok") != valid
    # Just registered by the ANM on the real site: found, not registered again.
    live = {"site": "live", "live_allowed": True, "session_rows": [row]}
    step = go("session", card, NEW, **live)
    assert (step.action == Action.OPEN_PERSON) == valid
    assert ("register the family yourself" in step.message) != valid
    # And the open record is accepted too.
    opened = go("verified", card, NEW, person_name=in_uwin)
    assert (opened.action == Action.CONTINUE) == valid


def test_the_brother_she_refused_is_not_opened_after_registration():
    """The card says Kiran. She said that Kiran Mala is not the child."""
    twin = CHILD.model_copy(update={"name": "Kiran Mala", "status": "Scheduled"})
    answers = NEW | {"not_listed": True}
    live = {"site": "live", "live_allowed": True, "session_rows": [twin]}
    step = go("session", {"child_name": "Kiran"}, answers, **live)
    assert step.kind == "stop" and "open the right child yourself" in step.message
    chosen = {"child_key": "Kiran Bala|0101"}
    assert go("verified", {"child_name": "Kiran"}, chosen, person_name="Kiran Mala").kind == "stop"
