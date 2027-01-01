"""The tools that the agents may use, and the dispatcher that guards them.

An agent can only ask for a tool. The dispatcher checks every request in plain code:
1. Is this tool allowed for this role?
2. Are the arguments valid?
3. Is this card or child in this user's own list?
There is no tool to submit, save, send or merge anything. A person does that with a button.
"""

import json
import logging
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.demo_cards import INDIA
from app.families import VISITS, FamilyChild, write_sms
from app.models import Role
from app.orders import Unclear, Work, check_new_dose, describe_change, find_dose, vaccines_in
from app.playbook import KNOWN_DOSES, Doses, alike

log = logging.getLogger("sahayika.agents")

# Things that only a person may do. A message that asks for one never starts a card.
ONLY_A_PERSON = re.compile(r"\b(submit|save|merge|delete|undo|otp|jama)\b|सबमिट|जमा", re.I)

TD_DOSES = {"Td-1", "Td-2", "Td-Booster"}  # for pregnant women


class ChatCard(BaseModel):
    """One card in the ANM's queue. It has no Aadhaar number."""

    id: str
    child_name: str
    phone: str = ""
    birth_date: date | None = None
    doses: list[str] = []
    done: bool = False


class DraftDose(BaseModel):
    dose: str
    date: str


class DraftCard(BaseModel):
    """What she typed, for the checking form. She fills in the rest there."""

    child_name: str
    phone: str
    doses: list[DraftDose]


class Outcome(BaseModel):
    """What the chat shows, and what the extension does next."""

    reply: str
    options: list[str] = []  # buttons
    start_card: str = ""  # the card that the fixed rules should now fill
    draft: DraftCard | None = None
    # For the ASHA. The page shows a button, and only her tap sends or saves it.
    child_id: int | None = None
    sms: str = ""
    visit: str = ""
    # Orders while a card is being filled. She confirms a change of doses with a tap.
    add: Doses = {}
    leave_out: list[str] = []
    choose: str = ""  # one of the buttons that are on her screen
    stop: bool = False


@dataclass
class Context:
    """Who is asking, and about what. It comes from the login, never from the AI."""

    role: Role
    cards: list[ChatCard]
    text: str  # everything she typed, to check that the AI did not invent a number
    last: str = ""  # only her last message
    session_date: date | None = None  # of the U-WIN session that is open on her page
    children: list[FamilyChild] = field(default_factory=list)  # for the ASHA
    work: Work = field(default_factory=Work)  # the card that is being filled now
    used: list[str] = field(default_factory=list)  # the tools so far, for the trace


class NotAllowed(Exception):
    """The message goes back to the agent, so it can correct itself."""


# --- What each tool needs. Anything else is refused. ---


class Args(BaseModel):
    model_config = ConfigDict(extra="forbid")


class NoArgs(Args):
    pass


class SearchArgs(Args):
    name: str = Field(min_length=2, max_length=60, description="The child's name")


class CardArgs(Args):
    card_id: str = Field(description="The id from get_queue or search_patient")


class AskArgs(Args):
    question: str = Field(max_length=200)
    options: list[str] = Field(default=[], max_length=4, description="Short answers, as buttons")


class EntryArgs(Args):
    kind: Literal["child", "pregnant_woman"]
    name: str = Field(description="In English letters. Empty if she did not say it")
    phone: str = Field(description="10 digits. Empty if she did not say it")
    dose: str = Field(description="Such as Penta-1 or Td-1. Empty if she did not say which dose")
    date_given: str = Field(
        description="today, yesterday or DD/MM/YYYY. Empty if she did not say when"
    )


# --- The tools ---


def summary(card: ChatCard) -> dict:
    return {"card_id": card.id, "name": card.child_name, "done": card.done}


def get_queue(context: Context, _: NoArgs) -> dict:
    return {"cards": [summary(card) for card in context.cards]}


def search_patient(context: Context, args: SearchArgs) -> dict:
    """Only searches her cards. U-WIN itself is searched later, by phone or Aadhaar number."""
    wanted = args.name.casefold()
    found = [
        card
        for card in context.cards
        if wanted in card.child_name.casefold() or alike(card.child_name, args.name)
    ]
    if not found:
        return {"found": [], "next": "Search again with another common spelling before you ask."}
    return {"found": [summary(card) for card in found]}


def my_card(context: Context, card_id: str) -> ChatCard:
    for card in context.cards:
        if card.id == card_id:
            return card
    raise NotAllowed("This card is not in her list. Use an id from get_queue or search_patient.")


def get_card(context: Context, args: CardArgs) -> dict:
    card = my_card(context, args.card_id)
    born = f"{card.birth_date:%d/%m/%Y}" if card.birth_date else "not known"
    return {**summary(card), "born": born, "doses_on_card": card.doses}


def fill_entry(context: Context, args: CardArgs) -> Outcome:
    """Hands the card to the fixed rules in playbook.py. The agent never touches U-WIN."""
    card = my_card(context, args.card_id)
    if ONLY_A_PERSON.search(context.last):
        raise NotAllowed(
            "She asked for something that only she can do in U-WIN. Tell her that you cannot do "
            "it, and that you can fill the card if she asks only for that."
        )
    if card.done:
        return Outcome(reply=f"{card.child_name}'s card is already done.")
    return Outcome(reply=f"I will fill {card.child_name}'s card.", start_card=card.id)


def ask_user(_: Context, args: AskArgs) -> Outcome:
    return Outcome(reply=args.question, options=args.options)


def read_day(text: str, session_date: date | None) -> date | None:
    """In a session, "today" means the session's own date, whatever the calendar says."""
    if text.casefold() in ("today", "yesterday"):
        if session_date is None:
            return None
        return session_date - timedelta(days=text.casefold() == "yesterday")
    # A short year gets 20 in front: 14/06/26 is 14/06/2026.
    text = re.sub(r"^(\d{1,2}/\d{1,2}/)(\d{2})$", r"\g<1>20\2", text)
    try:
        return datetime.strptime(text, "%d/%m/%Y").date()
    except ValueError:
        return None


def prepare_entry(context: Context, args: EntryArgs) -> Outcome:
    """Checks what she typed. Code asks for whatever is missing, so the AI cannot guess it."""
    said = context.text
    allowed = KNOWN_DOSES if args.kind == "child" else TD_DOSES
    dose = next((known for known in allowed if known.casefold() == args.dose.casefold()), "")
    day = read_day(args.date_given, context.session_date)
    said_day = re.search(r"\d{1,2}[/.-]\d{1,2}|today|yesterday|\baaj\b|\bkal\b|आज|कल", said, re.I)

    if not args.name.strip():
        return Outcome(reply="What is the name?")
    # The number must be in her own words, or the AI made it up.
    if not re.fullmatch(r"\d{10}", args.phone) or args.phone not in re.sub(r"[ -]", "", said):
        return Outcome(reply=f"What is the 10-digit mobile number for {args.name}?")
    if not dose:
        example = "Penta-1" if args.kind == "child" else "Td-1, Td-2 or Td-Booster"
        return Outcome(reply=f"Which dose was given to {args.name}? For example {example}.")
    if said_day and day is None and args.date_given.casefold() in ("today", "yesterday"):
        return Outcome(
            reply="Which date is that? I go by the session's date, and no session is open. "
            "Please open the session first, or write the date as DD/MM/YYYY."
        )
    if day is None or not said_day:
        return Outcome(reply=f"On which date was {dose} given to {args.name}?")
    if context.session_date and day > context.session_date:
        return Outcome(
            reply=f"{day:%d/%m/%Y} is after this session's date ({context.session_date:%d/%m/%Y}). "
            f"When was {dose} given?"
        )
    if day > datetime.now(INDIA).date() and not context.session_date:
        return Outcome(reply=f"{day:%d/%m/%Y} is in the future. When was {dose} really given?")

    understood = f"{args.name}, {args.phone}, {dose}, {day:%d/%m/%Y}"
    if args.kind == "pregnant_woman":
        return Outcome(
            reply=f"I understood: {understood}. But I have not learned U-WIN's Td screens for "
            "pregnant women yet, so please enter this one yourself."
        )
    draft = DraftCard(
        child_name=args.name,
        phone=args.phone,
        doses=[DraftDose(dose=dose, date=f"{day:%d/%m/%Y}")],
    )
    return Outcome(reply=f"I understood: {understood}. Please check the details.", draft=draft)


# --- Orders while a card is being filled ---


class ChangeArgs(Args):
    # Plain lists, because the AI service refused the more detailed form that was here first.
    add: list[str] = Field(
        default=[], max_length=15, description="As she said them, such as MR-1, JE or Vit A"
    )
    date_given: str = Field(
        default="",
        description="Of the doses in add: today, yesterday or DD/MM/YYYY. Empty if she did not say",
    )
    leave_out: list[str] = Field(default=[], max_length=15, description="Doses to skip")
    nothing_else: bool = Field(
        default=False, description="True only if she wants just these doses, and no others"
    )


class ButtonArgs(Args):
    button: str = Field(description="Exactly as in the list of buttons")


def change_doses(context: Context, args: ChangeArgs) -> Outcome:
    work = context.work
    understood = " ".join([*args.add, *args.leave_out])
    forgotten = vaccines_in(context.last) - vaccines_in(understood)
    if forgotten:
        raise NotAllowed(
            f"She also named {', '.join(sorted(forgotten))}. Put every vaccine that she named in "
            "add or in leave_out, as she wants it."
        )
    add: Doses = {}
    try:
        day = read_day(args.date_given, context.session_date)
        # A written date must be in her own words, or the AI made it up.
        if "/" in args.date_given and not re.search(r"\d{1,2}[/.-]\d{1,2}", context.last):
            day = None
        for said in args.add:
            code = find_dose(said, work)
            if args.date_given and day is None:
                raise Unclear(f"On which date was {code} given? Please write it as DD/MM/YYYY.")
            add[code] = check_new_dose(code, day, work, context.session_date)
        leave_out = [find_dose(dose, work) for dose in args.leave_out]
    except Unclear as problem:
        return Outcome(reply=str(problem))
    if args.nothing_else:
        leave_out += [code for code in work.doses if code not in work.saved]
    can_leave = [code for code in work.doses if code not in work.saved and code not in add]
    leave_out = [code for code in can_leave if code in leave_out]
    if not add and not leave_out:
        return Outcome(reply="There is nothing to change on this card.")
    return Outcome(reply=describe_change(add, leave_out), add=add, leave_out=leave_out)


def choose_button(context: Context, args: ButtonArgs) -> Outcome:
    if args.button not in context.work.options:
        raise NotAllowed("This button is not on her screen.")
    return Outcome(reply="", choose=args.button)


def stop_card(_: Context, __: NoArgs) -> Outcome:
    return Outcome(reply="All right, I have stopped.", stop=True)


# --- The ASHA's tools ---


class DueArgs(Args):
    status: Literal["overdue", "due", "soon", "ask_anm", "all"]


class FamilyArgs(Args):
    name: str = Field(min_length=2, max_length=60, description="The child's or mother's name")


class SmsArgs(Args):
    child_id: int
    language: Literal["hindi", "hinglish", "english"] = "hindi"


class VisitArgs(Args):
    child_id: int
    result: Literal["reminded", "will_come", "not_home", "refused", "moved_away"]


def family_summary(child: FamilyChild) -> dict:
    due = [f"{dose.dose} ({dose.status}, {dose.due:%d/%m/%Y})" for dose in child.due]
    return {"child_id": child.id, "name": child.name, "mother": child.mother_name, "due": due}


def get_due_list(context: Context, args: DueArgs) -> dict:
    found = [
        child
        for child in context.children
        if args.status == "all" or any(dose.status == args.status for dose in child.due)
    ]
    return {"count": len(found), "children": [family_summary(child) for child in found[:20]]}


def search_family(context: Context, args: FamilyArgs) -> dict:
    wanted = args.name.casefold()
    found = [
        child
        for child in context.children
        for name in [f"{child.name} {child.mother_name}"]
        if wanted in name.casefold()
        or alike(child.name, args.name)
        or alike(child.mother_name, args.name)
    ]
    if not found:
        return {"found": [], "next": "Search again with another common spelling before you ask."}
    return {"found": [family_summary(child) for child in found]}


def my_child(context: Context, child_id: int) -> FamilyChild:
    for child in context.children:
        if child.id == child_id:
            return child
    raise NotAllowed("This child is not in her village. Use an id from a search.")


def draft_sms(context: Context, args: SmsArgs) -> Outcome:
    child = my_child(context, args.child_id)
    text = write_sms(child, args.language)
    if not text:
        return Outcome(reply=f"Nothing is due for {child.name}, so there is no message to send.")
    reply = f"Here is a message for {child.name}'s family. Press Send if it is right."
    return Outcome(reply=reply, child_id=child.id, sms=text)


def draft_visit(context: Context, args: VisitArgs) -> Outcome:
    child = my_child(context, args.child_id)
    reply = f"{child.name}: {VISITS[args.result]}. Press Save visit if it is right."
    return Outcome(reply=reply, child_id=child.id, visit=args.result)


@dataclass
class Tool:
    description: str
    args: type[Args]
    run: Callable[[Context, Args], dict | Outcome]  # an Outcome ends the agent's work
    roles: tuple[Role, ...] = (Role.ANM,)


TOOLS = {
    "get_queue": Tool("List all her cards and whether each is done.", NoArgs, get_queue),
    "search_patient": Tool("Find her cards by the child's name.", SearchArgs, search_patient),
    "get_card": Tool("See one card's birth date and doses.", CardArgs, get_card),
    "fill_entry": Tool("Start filling one card on U-WIN.", CardArgs, fill_entry),
    "prepare_entry": Tool("Prepare a new entry from what she typed.", EntryArgs, prepare_entry),
    "ask_user": Tool("Ask her one short question.", AskArgs, ask_user, (Role.ANM, Role.ASHA)),
    "change_doses": Tool(
        "Add doses to this card, correct a dose's date, or leave doses out.", ChangeArgs, change_doses
    ),
    "choose_button": Tool("Answer the question on her screen.", ButtonArgs, choose_button),
    "stop_card": Tool("Stop working on this card.", NoArgs, stop_card),
    "get_due_list": Tool("List children by what is due.", DueArgs, get_due_list, (Role.ASHA,)),
    "search_family": Tool("Find a child by name.", FamilyArgs, search_family, (Role.ASHA,)),
    "draft_sms": Tool("Write a reminder SMS for her to send.", SmsArgs, draft_sms, (Role.ASHA,)),
    "draft_visit": Tool("Prepare a home visit for her to save.", VisitArgs, draft_visit, (Role.ASHA,)),
}


def describe(names: list[str]) -> list[dict]:
    """The tools in the form that the AI service expects."""
    return [
        {
            "type": "function",
            "function": {
                "name": name,
                "description": TOOLS[name].description,
                "parameters": TOOLS[name].args.model_json_schema(),
            },
        }
        for name in names
    ]


def dispatch(context: Context, allowed: list[str], name: str, arguments: str) -> dict | Outcome:
    """Every tool call from every agent comes through here."""
    try:
        tool = TOOLS.get(name)
        if tool is None or name not in allowed or context.role not in tool.roles:
            raise NotAllowed("You may not use this tool.")
        try:
            args = tool.args.model_validate(json.loads(arguments or "{}"))
        except (ValueError, ValidationError):
            raise NotAllowed("The arguments are not valid.") from None
        result = tool.run(context, args)
    except NotAllowed as problem:
        # Only a known name is logged, because the AI could put anything in it.
        shown = name if name in TOOLS else "unknown"
        log.info("tool=%s role=%s result=blocked", shown, context.role.value)
        context.used.append(f"{shown} (blocked)")
        return {"error": str(problem)}
    log.info("tool=%s role=%s result=ok", name, context.role.value)
    context.used.append(name)
    return result
