"""What Sahayika does next on U-WIN. Plain rules, no AI.

The extension looks at the page and describes it as a Screen. next_step() compares it
with the card and returns ONE Step. The extension carries it out, looks again and asks
again. Every answer comes from what is on the screen now, so asking twice is safe.

The buttons that save something in U-WIN are not in Action, so the agent cannot press them.
"""

from datetime import date
from difflib import SequenceMatcher
from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, Field

# ---------- What goes in ----------

DOSE_ORDER = [
    ["BCG"],
    ["OPV-0"],
    ["Hep B-0"],
    ["OPV-1", "OPV-2", "OPV-3", "OPV - Booster"],
    ["RVV-1", "RVV-2", "RVV-3"],
    ["fIPV-1", "fIPV-2", "fIPV-3"],
    ["PCV-1", "PCV-2", "PCV-Booster"],
    ["Penta-1", "Penta-2", "Penta-3"],
    ["MR-1", "MR-2"],
    ["JE-1", "JE-2"],
    ["DPT Booster-1", "DPT Booster-2"],
    [f"Vit A-{n}" for n in range(1, 10)],
]
KNOWN_DOSES = {code for series in DOSE_ORDER for code in series}

# Dose code -> date given. None means it was given earlier but the date is not known.
Doses = dict[str, date | None]


class Card(BaseModel):
    """The card, after the ANM has checked it."""

    kind: Literal["child", "pregnant_woman"] = "child"
    phone: str = ""
    # Only whether the card has an Aadhaar number. It is always the mother's, because a baby
    # has none. The number itself never comes here: the extension keeps it and types it.
    has_aadhaar: bool = False
    child_name: str = ""
    birth_date: date | None = None  # the child's, never the mother's
    gender: str = ""
    mother_name: str = ""
    village: str = ""
    asha: str = ""
    doses: Doses = Field(default_factory=dict)


class Row(BaseModel):
    """One person in a U-WIN table or list."""

    name: str
    mobile: str = ""
    type: str = ""
    id_last4: str = ""
    age_years: int | None = None
    status: str = ""  # Scheduled, Verified, Vaccinated or Rejected

    @property
    def key(self) -> str:
        # The guardian list shows an age and no ID, so the age is used there.
        return f"{self.name}|{self.id_last4 or self.age_years or ''}"


class Answers(BaseModel):
    """What the ANM has answered so far. None means she has not been asked."""

    phone_ok: bool = False  # she chose between the card's number and U-WIN's number
    child_key: str | None = None  # the child in the search results, chosen by her or by name
    wrong_child: bool = False  # that child had another birth date, so now she chooses
    different_name_ok: bool = False  # she confirmed a child whose name differs from the card
    not_listed: bool = False  # none of the children found is the one on the card
    not_in_aadhaar: bool = False  # the same, but only for the Aadhaar search
    child_is_new: bool = False
    guardian_key: str | None = None
    parent_is_new: bool = False
    parent_birth_year: str | None = None
    parent_birth_date: date | None = None  # only if U-WIN asks for the mother's full date
    only_card: bool = False  # eligible doses that are not on the card were not given
    # Not an answer: the extension notes that the agent has ticked the "OTP not received" box.
    otp_ticked: bool = False
    # Not an answer: the extension notes the mother that the Aadhaar search found.
    mother: Row | None = None
    guardian_is_mother: bool | None = None
    pvtg: str | None = None
    outside_village: bool | None = None
    leave_out: list[str] = Field(default_factory=list)  # doses she decided to skip
    # Doses with another date in U-WIN than on the card. She said to go on with U-WIN's date.
    keep_saved: list[str] = Field(default_factory=list)


class Page(StrEnum):
    SIGNED_OUT = "signed_out"
    DASHBOARD = "dashboard"
    SESSION = "session"
    SEARCH_RESULTS = "search_results"
    CONFIRM_MOBILE = "confirm_mobile"
    REGISTRATION = "registration"
    REGISTERED = "registered"
    VERIFY_ID = "verify_id"
    VERIFY_DETAILS = "verify_details"
    VERIFIED = "verified"
    VACCINATION = "vaccination"
    REVIEW_PREVIOUS = "review_previous"
    REVIEW_CURRENT = "review_current"
    VACCINATED = "vaccinated"
    UNKNOWN = "unknown"


class Screen(BaseModel):
    """What the extension sees on the U-WIN page right now."""

    page: Page
    site: Literal["practice", "live"] = "live"  # treated as live unless proven otherwise
    session_date: date | None = None
    session_open: bool = True
    slots_left: int = 1
    loading: bool = False
    error: str = ""
    # How often the same action was repeated without any change. Waiting for her does not count.
    tries: int = 0

    session_rows: list[Row] = Field(default_factory=list)  # all four tabs
    searched_for: str = ""  # the mobile number, or just "Aadhaar Card"
    results: list[Row] = Field(default_factory=list)

    form: dict[str, str] = Field(default_factory=dict)  # box label -> value now in it
    members: list[Row] = Field(default_factory=list)  # Existing Members

    person_name: str = ""
    person_birth_date: date | None = None

    tab: Literal["current", "previous"] = "current"
    asks_village: bool = False  # the LGD Village box is on the page
    saved: Doses = Field(default_factory=dict)  # doses U-WIN already has
    greyed_out: list[str] = Field(default_factory=list)  # saved, but U-WIN hides the dates
    # A single dose that U-WIN does not open under Previous. It has no date, so it is not saved.
    closed: list[str] = Field(default_factory=list)
    dose_states: dict[str, str] = Field(default_factory=dict)  # "eligible" or "upcoming"
    ticked: Doses = Field(default_factory=dict)
    review: Doses = Field(default_factory=dict)  # doses on a review or success page


# ---------- What comes out ----------

ANOTHER_PHONE = "Try another phone number"
KEEP_SAVED = "Yes, keep U-WIN's date"


class Action(StrEnum):
    """Everything the agent may do by itself. Nothing here saves a record."""

    OPEN_SESSION = "open_session"
    SEARCH = "search"
    CLEAR_SEARCH = "clear_search"
    ADD_TO_SESSION = "add_to_session"
    RETYPE_MOBILE = "retype_mobile"
    OPEN_REGISTRATION = "open_registration"
    FILL_FORM = "fill_form"
    OPEN_PERSON = "open_person"
    CONTINUE = "continue"
    SKIP_OTP = "skip_otp"
    TICK_OTP_BOX = "tick_otp_box"
    OPEN_TAB = "open_tab"
    TAG_TO_SESSION_SITE = "tag_to_session_site"
    TICK_DOSES = "tick_doses"
    TICK_ALL_ELIGIBLE = "tick_all_eligible"


class Step(BaseModel):
    kind: Literal[
        "act",  # the extension does `action`
        "ask",  # the agent needs an answer from the ANM
        "wait",  # the ANM must press or type something in U-WIN
        "stop",  # something is wrong; do nothing more
        "done",  # saved, and read back from the screen
    ]
    message: str
    action: Action | None = None
    values: dict[str, str | None] = Field(default_factory=dict)
    question: str = ""  # which field of Card or Answers the reply fills in
    child_key: str = ""  # the child found by name, for the extension to remember
    options: list[str] = Field(default_factory=list)
    progress: str = ""  # for example "Step 1 of 3: Mother"; empty means no change


def act(action: Action, message: str, values: dict | None = None) -> Step:
    return Step(kind="act", action=action, message=message, values=values or {})


def ask(question: str, message: str, options: list[str] | None = None) -> Step:
    return Step(kind="ask", question=question, message=message, options=options or [])


def wait(message: str) -> Step:
    return Step(kind="wait", message=message)


def stop(message: str) -> Step:
    return Step(kind="stop", message=message)


# ---------- Small helpers ----------


def show(day: date) -> str:
    return day.strftime("%d/%m/%Y")


def listed(codes) -> str:
    return ", ".join(codes)


def alike(first: str, second: str) -> bool:
    """True for small spelling differences, e.g. Pooja and Puja."""
    return SequenceMatcher(None, first.lower(), second.lower()).ratio() >= 0.75


def equal_name(first: str, second: str) -> bool:
    """The whole name is the same. Capital letters and extra spaces never matter."""
    return first.lower().split() == second.lower().split()


def same_name(first: str, second: str) -> bool:
    """True also when one of them has no last name, e.g. KIRAN and Kiran Demo."""
    short, long = sorted((first.lower().split(), second.lower().split()), key=len)
    return bool(short) and short[0] == long[0] and set(short) <= set(long)


def is_child(row: Row) -> bool:
    return row.type in ("Infant", "Children")


def as_values(doses: Doses) -> dict[str, str | None]:
    return {code: show(day) if day else None for code, day in doses.items()}


def doses_to_enter(card: Card, answers: Answers, screen: Screen) -> tuple[Doses, Doses]:
    """Split the card's doses into (previous, this session's). Doses U-WIN already has are left out.

    Only the session's own date decides. The computer's date is never used.
    """
    new = {
        code: day
        for code, day in card.doses.items()
        if code not in screen.saved and code not in answers.leave_out
    }
    current = {code: day for code, day in new.items() if day == screen.session_date}
    previous = {code: day for code, day in new.items() if code not in current}
    return previous, current


# ---------- Checks made before anything else ----------


def check_card(card: Card, session_date: date, page: Page) -> Step | None:
    """Find mistakes on the card before touching U-WIN."""
    if card.kind == "pregnant_woman":
        return stop(
            "I have not learned U-WIN's Td screens for pregnant women yet. Please enter this one yourself."
        )
    # With an Aadhaar number, the search can start before the mobile number is known.
    searching = page in (Page.DASHBOARD, Page.SESSION, Page.SEARCH_RESULTS)
    can_wait = searching and card.has_aadhaar and not card.phone
    if not can_wait and not (card.phone.isdigit() and len(card.phone) == 10):
        return ask("phone", "I need the family's 10-digit mobile number.")
    if card.birth_date is None:
        return ask("birth_date", "What is the child's date of birth?")
    if not card.doses:
        return ask("doses", "I found no doses on this card. Which doses were given?")

    unknown = [code for code in card.doses if code not in KNOWN_DOSES]
    if unknown:
        return ask("doses", f"I do not know this vaccine: {listed(unknown)}. Please check the card.")

    for code, day in card.doses.items():
        if day and day < card.birth_date:
            return ask("doses", f"{code} is dated {show(day)}, before the child was born. Please check.")
        if day and day > session_date:
            return ask(
                "doses",
                f"{code} is dated {show(day)}, after this session's date ({show(session_date)}). "
                "Is the date or the session wrong?",
            )

    for series in DOSE_ORDER:
        dates = [card.doses[code] for code in series if card.doses.get(code)]
        if any(later <= earlier for earlier, later in zip(dates, dates[1:])):
            return ask("doses", f"The dates for {listed(series)} are not in order. Please check the card.")
    return None


def check_gaps(card: Card, answers: Answers, saved: Doses) -> Step | None:
    """U-WIN opens a dose only after the one before it, e.g. OPV-2 needs OPV-1."""
    for series in DOSE_ORDER:
        for before, code in zip(series, series[1:]):
            entering = code in card.doses and code not in saved and code not in answers.leave_out
            has_before = before in saved or (before in card.doses and before not in answers.leave_out)
            if entering and not has_before:
                return ask(
                    "doses",
                    f"The card has {code} but not {before}. Was {before} given? "
                    f"U-WIN will not accept {code} without it.",
                    [f"Yes, {before} was given", f"Leave out {code}"],
                )
    return None


def check_name(card: Card, answers: Answers) -> Step | None:
    """Twins share a birth date, so a different name always needs a second yes."""
    if not (answers.child_key and card.child_name) or answers.different_name_ok:
        return None
    chosen = answers.child_key.split("|")[0]
    if same_name(chosen, card.child_name):
        return None
    return ask(
        "different_name_ok",
        f"The card says {card.child_name}, but you chose {chosen}. "
        "Are you sure this is the same child, and not a twin, brother or sister?",
        ["Yes, same child", "No, choose again"],
    )


def check_person(card: Card, answers: Answers, screen: Screen) -> Step | None:
    """Make sure the open record is the child on the card."""
    must_have_date = screen.page == Page.VACCINATION  # the only page that shows it
    if not screen.person_name or (must_have_date and not screen.person_birth_date):
        return stop("I cannot read whose record is open, so I have stopped.")
    if screen.person_birth_date and screen.person_birth_date != card.birth_date:
        wrong = stop(
            f"Wrong child? U-WIN shows birth date {show(screen.person_birth_date)}, "
            f"but the card says {show(card.birth_date)}. I have not filled anything. "
            "To choose another child, please close this record and press Continue."
        )
        wrong.question = "wrong_child"
        return wrong
    if answers.child_key:
        chosen = answers.child_key.split("|")[0]
        fits = equal_name(screen.person_name, chosen)
    else:
        chosen = card.child_name
        fits = not chosen or same_name(screen.person_name, chosen)
    if not fits:
        return stop(f"This card is for {chosen}, but {screen.person_name} is open. Please close this record.")
    return None


# ---------- One function for each U-WIN page ----------


def on_dashboard(card: Card, answers: Answers, screen: Screen) -> Step:
    if not screen.session_open:
        return stop("No session is open. Please check the session site.")
    return act(Action.OPEN_SESSION, "Opening the session.")


def on_session(card: Card, answers: Answers, screen: Screen) -> Step:
    # Find the child in this session, if they were already added or just registered.
    if answers.child_key:
        found = [row for row in screen.session_rows if row.key == answers.child_key]
    elif answers.child_is_new:
        family = [r for r in screen.session_rows if is_child(r) and r.mobile == card.phone]
        found = [row for row in family if equal_name(row.name, card.child_name)]
        similar = [row for row in family if same_name(row.name, card.child_name)]
        if similar and not found:
            # Kiran on the card, and now Kiran Demo in U-WIN. But if she said "none of these"
            # before, it could be the brother or sister that she meant, so she opens the child.
            if not (answers.not_listed or answers.not_in_aadhaar):
                found = similar
            elif screen.site != "practice":
                return stop(
                    f"{listed(row.name for row in similar)} is in this session. If you have "
                    "registered the child, please open the right child yourself. If not, "
                    "register the child first. Then press Continue."
                )
    else:
        found = []

    if len(found) > 1:
        return wait("Two people here look the same to me. Please open the right child yourself.")
    if found:
        child = found[0]
        if child.status in ("Scheduled", "Verified"):
            return act(Action.OPEN_PERSON, f"Opening {child.name}.", {"person": child.key})
        return stop(
            f"{child.name} is already under {child.status} in this session, so I will not enter anything again. "
            "If that entry is wrong, press Undo Vaccination Detail and tell me."
        )

    if screen.slots_left <= 0:
        return stop("This session has no slots left.")
    if answers.child_is_new:
        return act(Action.OPEN_REGISTRATION, "Opening On-Site Registration.")
    if card.has_aadhaar:
        # None tells the extension to type the number it is keeping.
        return act(Action.SEARCH, "Searching by Aadhaar number.", {"Aadhaar Card": None})
    return search_by_mobile(card)


def search_by_mobile(card: Card) -> Step:
    return act(Action.SEARCH, "Searching by mobile number.", {"Mobile Number": card.phone})


def after_aadhaar_search(card: Card, answers: Answers, screen: Screen) -> Step:
    """The mother's Aadhaar often finds the child too. If not, the mobile number is searched."""
    if not answers.not_in_aadhaar and likely_children(card, screen):
        return ask_which_child(card, screen, "aadhaar_child", ["None of these, search by mobile"])
    parents = [row for row in screen.results if not is_child(row)]
    if len(parents) == 1 and parents[0].mobile != card.phone and not answers.phone_ok:
        parent = parents[0]
        return ask(
            "phone_ok",
            f"Aadhaar found {parent.name}, whose number in U-WIN is {parent.mobile}. "
            f"The card says {card.phone or 'nothing'}. Which number should I search?",
            [number for number in (parent.mobile, card.phone) if number],
        )
    if not card.phone:
        return ask("phone", "Aadhaar did not find the family. What is their mobile number?")
    return search_by_mobile(card)


def on_search_results(card: Card, answers: Answers, screen: Screen) -> Step:
    if answers.child_key:
        if any(row.key == answers.child_key for row in screen.session_rows):
            return act(Action.CLEAR_SEARCH, "This child is already in this session.")
        same = [row for row in screen.results if row.key == answers.child_key]
        if len(same) > 1:
            return wait("Two people here look the same to me. Please add the right child yourself.")
        if same and screen.slots_left <= 0:
            return stop("This session has no slots left.")
        if same:
            message = f"Adding {same[0].name} to the session of {show(screen.session_date)}."
            return act(Action.ADD_TO_SESSION, message, {"person": same[0].key})
    if answers.child_is_new:
        return act(Action.CLEAR_SEARCH, "Closing the search.")
    child = only_match(card, answers, screen)
    if child:
        # No tap is needed. The birth date is checked later, on the vaccines page.
        part = "name" if equal_name(child.name, card.child_name) else "first name"
        step = on_search_results(card, answers.model_copy(update={"child_key": child.key}), screen)
        step.child_key = child.key
        step.message = f"✅ I found {child.name}. The {part} matches the card. {step.message}"
        return step
    if screen.searched_for == "Aadhaar Card":
        return after_aadhaar_search(card, answers, screen)
    if screen.searched_for != card.phone:
        return search_by_mobile(card)

    if answers.not_listed or not any(is_child(row) for row in screen.results):
        return plan_registration(card, answers, screen)
    return ask_which_child(card, screen, "child_key", ["None of these children", ANOTHER_PHONE])


def name_on_card(card: Card) -> str:
    return card.child_name or f"Baby of {card.mother_name}"


def only_match(card: Card, answers: Answers, screen: Screen) -> Row | None:
    """The child, if exactly one child in the results has the card's name.

    She chooses herself if the baby has no name, or if she already refused a child.
    """
    if answers.not_listed or answers.not_in_aadhaar or answers.wrong_child:
        return None
    if screen.searched_for not in ("Aadhaar Card", card.phone):
        return None  # these are the results of another number
    same = [r for r in screen.results if is_child(r) and same_name(r.name, card.child_name)]
    return same[0] if len(same) == 1 else None


def likely_children(card: Card, screen: Screen) -> list[Row]:
    """The children in the results whose name is like the one on the card."""
    name = name_on_card(card)
    children = [row for row in screen.results if is_child(row)]
    return [row for row in children if same_name(row.name, name) or alike(row.name, name)]


def ask_which_child(card: Card, screen: Screen, question: str, more: list[str]) -> Step:
    name = name_on_card(card)
    children = [row for row in screen.results if is_child(row)]
    likely = likely_children(card, screen)
    if len(likely) == 1 and equal_name(likely[0].name, name):
        message = f"✅ I found {likely[0].name}. The name matches the card. Is this the child?"
    elif len(likely) == 1 and same_name(likely[0].name, name):
        message = (
            f"✅ I found {likely[0].name}. The first name matches the card ({name}). "
            "Is this the child?"
        )
    elif len(likely) == 1:
        message = (
            f"I found {likely[0].name}, but the card says {name}. Is this the child on the card?"
        )
    elif likely:
        message = f"{len(likely)} children here look like {name}. Which one is it?"
    else:
        message = f"I did not find {name}, but this family has other children. Is it one of them?"
    # She chooses, because families share numbers and twins have similar names.
    others = [row for row in children if row not in likely]
    options = [row.key for row in likely + others]
    return ask(question, message, options + more)


def find_mother(card: Card, answers: Answers, adults: list[Row]) -> Row | None:
    """The mother, if it is certain which of these adults she is."""
    name = answers.mother.name if answers.mother else card.mother_name
    exact = [row for row in adults if equal_name(row.name, name)]
    found = exact or [row for row in adults if same_name(row.name, name)]
    return found[0] if len(found) == 1 else None


def plan_registration(card: Card, answers: Answers, screen: Screen) -> Step:
    """The child was not found. Show who was, and what happens next."""
    if answers.mother and answers.mother.mobile != card.phone:
        # The child may be there too, so look before registering anyone.
        return ask(
            "phone_ok",
            f"{answers.mother.name} is in U-WIN with the number {answers.mother.mobile}. "
            "Shall I look for the child there?",
            [answers.mother.mobile, ANOTHER_PHONE],
        )

    child = f"❌ Child: {card.child_name or 'no name on the card'}"
    choices = ["Yes, start", ANOTHER_PHONE]
    adults = [row for row in screen.results if not is_child(row)]
    if not adults:
        return ask(
            "register_family",
            "Neither of them is in U-WIN yet:\n"
            f"❌ Mother: {card.mother_name or 'no name on the card'}\n{child}\n\n"
            "I will register the mother first, then the child.",
            choices,
        )
    mother = find_mother(card, answers, adults)
    if mother:
        return ask(
            "register_child",
            "Only the mother is in U-WIN:\n"
            f"✅ Mother: {mother.name}\n{child}\n\nI will register only the child.",
            choices,
        )
    return ask(
        "register_child",
        f"The child is not in U-WIN yet:\n{child}\n"
        f"✅ Already on this number: {listed(row.name for row in adults)}\n\n"
        "I will ask you who the guardian is, then register the child.",
        choices,
    )


def on_confirm_mobile(card: Card, answers: Answers, screen: Screen) -> Step:
    # U-WIN checks it against its own number, which is the one in this person's row.
    same = [row.mobile for row in screen.results if row.key == answers.child_key]
    mobile = same[0] if len(same) == 1 else card.phone
    return act(Action.RETYPE_MOBILE, "Typing the mobile number again.", {"Mobile Number": mobile})


def on_registration(card: Card, answers: Answers, screen: Screen) -> Step:
    # The list of existing members appears only after both mobile boxes are filled.
    phone = {"Mobile Number": card.phone, "Confirm Mobile Number": card.phone}
    if not filled(phone, screen):
        return act(Action.FILL_FORM, "Filling the mobile number.", phone)
    if len(screen.members) >= 10:
        return stop("10 people already use this mobile number, so U-WIN will not accept another.")

    same_child = [r for r in screen.members if card.child_name and equal_name(r.name, card.child_name)]
    if same_child:
        return stop(f"{card.child_name} is already registered with this number. Please search again.")

    if answers.guardian_key:
        return register_child(card, answers, screen)

    # Babies are in this list too, so offer only adults.
    adults = [row for row in screen.members if (row.age_years or 0) >= 18]
    if len({row.key for row in adults}) < len(adults):
        return stop("Two adults here look the same to me. Please register this child yourself.")
    mother = find_mother(card, answers, adults)
    if mother:
        # No need to ask who the guardian is. The ANM still checks the form.
        known = {"guardian_key": mother.key, "guardian_is_mother": True}
        return register_child(card, answers.model_copy(update=known), screen)

    # Never offer to register a mother who is already in U-WIN.
    just_added = answers.parent_is_new and any(equal_name(r.name, card.mother_name) for r in adults)
    found = answers.mother is not None and answers.mother.mobile == card.phone
    if adults and (just_added or found or not answers.parent_is_new):
        return ask(
            "guardian_key",
            "Who is this child's guardian?",
            [row.key for row in adults] + ([] if just_added or found else ["Not in this list"]),
        )
    return register_parent(card, answers, screen)


def register_parent(card: Card, answers: Answers, screen: Screen) -> Step:
    """Only when neither the child nor the mother was found.

    The card gives the mother's name, phone and Aadhaar number. Its birth date is the
    child's, so the ANM is asked for the mother's.
    """
    if answers.mother and answers.mother.mobile != card.phone:
        return ask(
            "phone_ok",
            f"The mother is already in U-WIN with the number {answers.mother.mobile}, "
            "so I will not register her again. Shall I register the child with that number?",
            [answers.mother.mobile],
        )
    if not card.mother_name:
        return ask("mother_name", "The parent must be registered first. What is the mother's name?")
    if not answers.parent_birth_year:
        return ask("parent_birth_year", f"In which year was {card.mother_name} born?")
    # The year and category decide which other boxes U-WIN shows, so they come first.
    adult = {"Year of Birth": answers.parent_birth_year, "Type of Category": "Citizen/Guardian"}
    if not filled(adult, screen):
        return act(Action.FILL_FORM, "Filling the mother's birth year and category.", adult)

    values: dict[str, str | None] = {"Full Name": card.mother_name, "Gender": "Female"}
    # The tutorial does not show these two for a parent. If they stay, she is asked.
    if "Date of Birth" in screen.form:
        if not answers.parent_birth_date:
            return ask(
                "parent_birth_date",
                f"What is {card.mother_name}'s own date of birth (DD/MM/YYYY)?",
            )
        values["Date of Birth"] = show(answers.parent_birth_date)
    if "PVTG" in screen.form:
        if not answers.pvtg:
            return ask_pvtg()
        values["PVTG"] = answers.pvtg
    if card.has_aadhaar:
        values |= {"Photo ID Type": "Aadhaar Card", "Photo ID Number": None}

    if not filled(values, screen):
        return act(Action.FILL_FORM, "Filling the mother's details.", values)
    if card.has_aadhaar:
        return wait(
            "I filled the mother's Aadhaar number from the card. "
            "Please check every box and press Submit."
        )
    return wait("Please choose the photo ID, type its number, check the form and press Submit.")


def ask_pvtg() -> Step:
    message = "Is the family from a PVTG (a specially listed tribal group)?"
    return ask("pvtg", message, ["Yes", "No"])


def register_child(card: Card, answers: Answers, screen: Screen) -> Step:
    if not card.child_name:
        return ask("child_name", "What name should I enter for the child?")
    if not card.gender:
        return ask("gender", "Is the child a boy or a girl?", ["Male", "Female", "Others"])
    if answers.guardian_is_mother is None:
        return ask("guardian_is_mother", "Is the guardian the child's mother?", ["Yes", "No"])
    if not answers.pvtg:
        return ask_pvtg()

    age_in_days = (screen.session_date - card.birth_date).days
    values = {
        "Year of Birth": str(card.birth_date.year),
        # U-WIN fills 1 January by itself, so the real date must always be written.
        "Date of Birth": show(card.birth_date),
        "Type of Category": "Infant" if age_in_days < 365 else "Children",
        "PVTG": answers.pvtg,
        "Select Primary Guardian": answers.guardian_key,
        "Full Name": card.child_name,
        "Gender": card.gender,
        "Relationship of child to Guardian": "Mother" if answers.guardian_is_mother else "Guardian",
    }
    if not filled(values, screen):
        return act(Action.FILL_FORM, "Filling the child's details.", values)
    return wait("Please check the child's details and press Submit.")


def filled(values: dict[str, str | None], screen: Screen) -> bool:
    """None is the Aadhaar number. The extension only says that its box is "Filled"."""
    return all(screen.form.get(label) == (value or "Filled") for label, value in values.items())


def on_registered(card: Card, answers: Answers, screen: Screen) -> Step:
    return wait("The parent is registered. This message closes by itself.")


def on_verify_id(card: Card, answers: Answers, screen: Screen) -> Step:
    return act(Action.CONTINUE, "Nothing to fill here. Continuing.")


def on_verify_details(card: Card, answers: Answers, screen: Screen) -> Step:
    wrong = check_person(card, answers, screen)
    if wrong:
        return wrong

    # The Hb date, the Hb value and counselling are not mandatory, so they are always left empty.
    if screen.form.get("OTP skipped") != "Yes":
        return act(Action.SKIP_OTP, "Pressing skip OTP.")
    if screen.form.get("OTP not received") != "Yes":
        if answers.otp_ticked:  # the ANM took the tick away, so it is not put back
            return wait(
                "You unticked the OTP box, so I have left it. If the OTP came, please type it and "
                "press Verify & Continue. If it did not come, tick the box again."
            )
        return act(Action.TICK_OTP_BOX, "Ticking that the OTP was not received.")
    year = {
        "Select Authentication Type": "Year Of Birth",
        "Year of Birth": str(card.birth_date.year),
    }
    if not filled(year, screen):
        return act(Action.FILL_FORM, "Filling the child's year of birth.", year)
    return wait(
        "I ticked that the OTP was not received, and filled the year of birth. Please check and "
        "press Verify & Continue. If the OTP did come, untick the box first."
    )


def on_verified(card: Card, answers: Answers, screen: Screen) -> Step:
    return check_person(card, answers, screen) or act(Action.CONTINUE, "Verified. Continuing.")


def on_vaccination(card: Card, answers: Answers, screen: Screen) -> Step:
    problem = check_person(card, answers, screen) or check_gaps(card, answers, screen.saved)
    if problem:
        return problem

    different = [
        code
        for code, day in card.doses.items()
        if day and screen.saved.get(code) not in (None, day) and code not in answers.keep_saved
    ]
    if different:
        lines = [
            f"{code}: U-WIN has {show(screen.saved[code])}, the card says {show(card.doses[code])}"
            for code in different
        ]
        step = ask(
            "keep_saved",
            "These dates are different:\n" + "\n".join(lines) + "\n\nPlease look at the card. "
            "I never change a saved date. Shall I keep U-WIN's date and go on?",
            [KEEP_SAVED, "No, stop here"],
        )
        step.values = as_values({code: screen.saved[code] for code in different})
        return step

    previous, current = doses_to_enter(card, answers, screen)

    # Older doses always come first. Otherwise U-WIN saves them with this session's date.
    if previous:
        blocked = [code for code in previous if code in screen.closed and not opens_later(code, previous)]
        if blocked:
            return ask(
                "leave_out",
                f"U-WIN has {listed(blocked)} greyed out but shows no date, so it is not saved there. "
                "I cannot tick it. Shall I leave it out and go on with the other doses?",
                [f"Leave out {listed(blocked)}", "I will handle this child myself"],
            )
        if screen.tab != "previous":
            return act(Action.OPEN_TAB, "Opening Previous Vaccination.", {"tab": "previous"})
        return tick(previous, screen, "Please check the older doses and press Save & Continue.")

    # Eligible only means that the dose is due. The ANM knows if it was given, so she says it once.
    # After a yes, the extension writes these doses on the card like all the others.
    eligible = [code for code, state in screen.dose_states.items() if state == "eligible"]
    due = [code for code in eligible if code not in [*current, *answers.leave_out]]
    if due and not answers.only_card:
        step = ask(
            "only_card",
            f"U-WIN also shows these doses as eligible, but the card does not have them: "
            f"{listed(due)}. Were they given on {show(screen.session_date)}?",
            ["Yes, all were given", "No, only the card's doses"],
        )
        step.values = as_values(dict.fromkeys(due, screen.session_date))
        return step

    if not current:
        return Step(kind="done", message=finish("Every dose on the card is already in U-WIN.", card, answers, screen))

    if screen.tab != "current":
        return act(Action.OPEN_TAB, "Opening Current Vaccination.", {"tab": "current"})

    not_open = [code for code in current if screen.dose_states.get(code) != "eligible"]
    if not_open:
        return ask(
            "leave_out",
            f"U-WIN is not accepting {listed(not_open)} in this session. Please check the card.",
            [f"Leave out {listed(not_open)}", "I will handle this child myself"],
        )

    place = choose_village(card, answers, screen)
    if place:
        return place

    message = f"Please check the doses of {show(screen.session_date)} and press Save & Continue."
    if due:
        message += f" Not ticked, because it was not given: {listed(due)}."
    step = tick(current, screen, message)
    # The select-all box ticks every eligible dose, so it is not used if one was left out.
    if step.action == Action.TICK_DOSES and set(current) == set(eligible):
        step.action = Action.TICK_ALL_ELIGIBLE
        step.message = f"Ticking all eligible doses: {listed(current)}."
    return step


def opens_later(code: str, entering: Doses) -> bool:
    """A closed dose opens once the dose before it is ticked, so it is not a problem yet."""
    series = next(series for series in DOSE_ORDER if code in series)
    return any(before in entering for before in series[: series.index(code)])


def choose_village(card: Card, answers: Answers, screen: Screen) -> Step | None:
    if not screen.asks_village or screen.form.get("Tag To Session Site") == "Yes":
        return None
    if screen.site != "practice":  # these questions were never seen on the real site
        return stop(
            "Please choose the village and ASHA, or tick Tag To Session Site. Then press Continue."
        )
    if answers.outside_village is None:
        return ask("outside_village", "Is this child from another village?", ["Yes", "No"])
    if answers.outside_village:
        return act(Action.TAG_TO_SESSION_SITE, "Ticking Tag To Session Site.")
    if not card.village:
        return ask("village", "Which village is the child from?")
    # U-WIN lists the ASHAs only after the village is chosen.
    if not card.asha and not filled({"LGD Village": card.village}, screen):
        return act(Action.FILL_FORM, "Choosing the village.", {"LGD Village": card.village})
    if not card.asha:
        return ask("asha", "Who is the ASHA for this family?")
    place = {"LGD Village": card.village, "Asha": card.asha}
    if filled(place, screen):
        return None
    return act(Action.FILL_FORM, "Choosing the village and ASHA.", place)


def tick(wanted: Doses, screen: Screen, message: str) -> Step:
    extra = [code for code in screen.ticked if code not in wanted]
    if extra:
        return stop(f"{listed(extra)} is ticked but should not be. Please untick it.")
    if screen.ticked != wanted:
        return act(Action.TICK_DOSES, f"Ticking {listed(wanted)}.", as_values(wanted))
    return wait(message)


def on_review_previous(card: Card, answers: Answers, screen: Screen) -> Step:
    previous, _ = doses_to_enter(card, answers, screen)
    return check_review(previous, screen, "Submit")


def on_review_current(card: Card, answers: Answers, screen: Screen) -> Step:
    _, current = doses_to_enter(card, answers, screen)
    return check_review(current, screen, "Vaccinate Member")


def check_review(wanted: Doses, screen: Screen, button: str) -> Step:
    if screen.review != wanted:
        return stop(f"This page does not match the card. Do not press {button}. Please press Back.")
    return wait(f"This matches the card. Please check it and press {button}.")


def on_vaccinated(card: Card, answers: Answers, screen: Screen) -> Step:
    """Read the saved record back. This is the only way a new entry becomes 'done'."""
    wanted = {
        code: day
        for code, day in card.doses.items()
        if day == screen.session_date and code not in answers.leave_out + answers.keep_saved
    }
    wrong = check_person(card, answers, screen)
    if wrong:
        return wrong
    older = {code: day for code, day in card.doses.items() if code not in wanted}
    if screen.review and screen.review.items() <= older.items():
        # The success page of older doses. This session's doses are still to come.
        if wanted:
            return stop(
                f"The older doses are saved and match the card: {listed(screen.review)}. "
                f"Still to enter: {listed(wanted)}. Please open this child again, then press Continue."
            )
        wanted = screen.review
    if not wanted or screen.review != wanted:
        return stop(
            "The saved record does not match the card. Please press Undo Vaccination Detail "
            "under the Vaccinated tab. Then I will read what is left and fill only what is missing."
        )
    return Step(kind="done", message=finish(f"Saved and checked for {screen.person_name}: {listed(wanted)}.", card, answers, screen))


def finish(message: str, card: Card, answers: Answers, screen: Screen) -> str:
    if answers.leave_out:
        message += f" Not entered: {listed(answers.leave_out)}."
    if answers.keep_saved:
        message += f" U-WIN's date was kept for {listed(answers.keep_saved)}."
    hidden = [code for code in card.doses if code in screen.greyed_out]
    if hidden:
        message += f" U-WIN has closed {listed(hidden)}, so I could not check those dates."
    return message


VACCINE_PAGES = (
    Page.VERIFY_ID,
    Page.VERIFY_DETAILS,
    Page.VERIFIED,
    Page.VACCINATION,
    Page.REVIEW_PREVIOUS,
    Page.REVIEW_CURRENT,
    Page.VACCINATED,
)

PAGES = {
    Page.DASHBOARD: on_dashboard,
    Page.SESSION: on_session,
    Page.SEARCH_RESULTS: on_search_results,
    Page.CONFIRM_MOBILE: on_confirm_mobile,
    Page.REGISTRATION: on_registration,
    Page.REGISTERED: on_registered,
    Page.VERIFY_ID: on_verify_id,
    Page.VERIFY_DETAILS: on_verify_details,
    Page.VERIFIED: on_verified,
    Page.VACCINATION: on_vaccination,
    Page.REVIEW_PREVIOUS: on_review_previous,
    Page.REVIEW_CURRENT: on_review_current,
    Page.VACCINATED: on_vaccinated,
}


# On the real U-WIN she does only the pages and steps that were watched there once, see
# docs/real-uwin.md. The ANM does the rest.
LIVE_PAGES = (Page.SESSION, Page.SEARCH_RESULTS, Page.CONFIRM_MOBILE, *VACCINE_PAGES)
LIVE_ACTIONS = (
    Action.SEARCH,
    Action.CLEAR_SEARCH,
    Action.ADD_TO_SESSION,
    Action.RETYPE_MOBILE,
    Action.OPEN_PERSON,
    Action.CONTINUE,
    Action.SKIP_OTP,
    Action.TICK_OTP_BOX,
    Action.FILL_FORM,  # only the birth year, because registration is not a live page
    Action.OPEN_TAB,
    Action.TICK_DOSES,
    Action.TICK_ALL_ELIGIBLE,
)


def hand_over(screen: Screen, action: Action | None = None) -> Step:
    """Tell the ANM what to do where the agent does not know the real U-WIN yet.

    It is a stop, so nothing on the page is touched while she works, until she presses Continue.
    """
    if action == Action.OPEN_REGISTRATION or screen.page == Page.REGISTRATION:
        return stop(
            "I cannot fill the real registration form yet. Please register the family yourself: "
            "the mother first, then the child. Press Continue when you are back on the session."
        )
    if screen.page == Page.DASHBOARD:
        return wait("Please open the session in U-WIN yourself. I will start from there.")
    return stop("I do not know this page of the real U-WIN yet. Please do it yourself.")


def progress(card: Card, answers: Answers, screen: Screen) -> str:
    """Tells the ANM how far a registration is. Other pages keep the last step."""
    if not answers.child_is_new:
        return ""
    steps = (["Mother"] if answers.parent_is_new else []) + ["Child", "Vaccines"]
    if screen.page in VACCINE_PAGES:
        now = "Vaccines"
    elif screen.page == Page.REGISTRATION:
        mother_done = answers.guardian_key or find_mother(card, answers, screen.members)
        now = "Mother" if answers.parent_is_new and not mother_done else "Child"
    else:
        return ""
    return f"Step {steps.index(now) + 1} of {len(steps)}: {now}"


def next_step(card: Card, answers: Answers, screen: Screen, live_allowed: bool = False) -> Step:
    """The one function the extension needs: what should happen now?"""
    step = decide(card, answers, screen, live_allowed)
    step.progress = progress(card, answers, screen)
    return step


def decide(card: Card, answers: Answers, screen: Screen, live_allowed: bool) -> Step:
    live = screen.site != "practice"
    if live and not live_allowed:
        return stop("The real U-WIN is switched off. I work only on the practice site.")
    if screen.page == Page.SIGNED_OUT:
        return wait("Please sign in to U-WIN yourself. I never read your password or OTP.")
    if screen.loading:
        return wait("U-WIN is loading.")
    if screen.error:
        return stop(f'U-WIN says: "{screen.error}". Please check, then ask me to continue.')
    if live and screen.page not in LIVE_PAGES:
        return hand_over(screen)
    if screen.page not in PAGES:
        return stop("I do not recognise this page, so I have stopped.")

    # Without this date, an old dose could be saved as given in this session.
    if screen.session_date is None:
        return stop("I cannot read this session's date, so I have stopped.")

    problem = check_card(card, screen.session_date, screen.page) or check_name(card, answers)
    if problem:
        return problem

    step = PAGES[screen.page](card, answers, screen)
    if live and step.kind == "act" and step.action not in LIVE_ACTIONS:
        return hand_over(screen, step.action)
    if step.kind == "act" and screen.tries >= 2:
        return stop(f"I tried twice and the page did not change ({step.message}) Please check it.")
    return step
