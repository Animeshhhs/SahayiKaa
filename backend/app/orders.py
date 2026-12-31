"""What the ANM may tell the assistant while a card is being filled, e.g. "add mr1, je and vitamin A".

The AI only finds out what she means. The code here decides which dose that is, from what U-WIN
offers, and the extension then asks her to confirm. The fixed rules in playbook.py do the rest.
"""

import re
from datetime import date

from pydantic import BaseModel, Field

from app.playbook import DOSE_ORDER, Doses, listed, show


class Work(BaseModel):
    """What the assistant is doing right now, as the extension describes it."""

    question: str = Field(default="", max_length=600)  # her last message, if she waits for a reply
    options: list[str] = Field(default=[], max_length=20)  # the buttons under it
    doses: Doses = {}  # on the card
    saved: list[str] = []  # already in U-WIN
    dose_states: dict[str, str] = {}  # "eligible" means that U-WIN accepts it in this session


def short(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", text.casefold())


# Other names for the same vaccine.
ALSO = {
    "vitamina": "vita",
    "pentavalent": "penta",
    "polio": "opv",
    "rotavirus": "rvv",
    "rota": "rvv",
    "ipv": "fipv",
    "measles": "mr",
    "hepatitisb": "hepb",
    "pneumococcal": "pcv",
}


FAMILIES = {re.sub(r"(\d|booster\d?)$", "", short(code)) for series in DOSE_ORDER for code in series}


def vaccines_in(text: str) -> set[str]:
    """The vaccines she named, e.g. {"mr", "je"}. Used to see if the AI forgot one."""
    words = short_words(text)
    return {
        ALSO.get(name, name)
        for name in FAMILIES | set(ALSO)
        if re.search(rf"\b{name}(\d|booster\d?)?\b", words)
    }


def short_words(text: str) -> str:
    """ "MR-1, vitamin A" -> "mr1 vitamina" """
    words = re.sub(r"[^a-z0-9]+", " ", text.casefold())
    words = re.sub(r"\b(vit(?:amin)?) a\b", r"\1a", words)
    words = words.replace("hep b", "hepb").replace("hepatitis b", "hepatitisb")
    return re.sub(r"([a-z]) (\d)\b", r"\1\2", words)


class Unclear(Exception):
    """She must say it more clearly. The message is shown to her."""


def find_dose(said: str, work: Work) -> str:
    """The exact dose. "JE" alone means the JE dose that U-WIN accepts now."""
    name = short(said)
    for other, usual in ALSO.items():
        if name.startswith(other):
            name = usual + name.removeprefix(other)
            break
    codes = {short(code): code for series in DOSE_ORDER for code in series}
    if name in codes:
        return codes[name]
    family = [code for key, code in codes.items() if re.fullmatch(rf"{name}(\d|booster\d?)", key)]
    if not name or not family:
        raise Unclear(f'I do not know the vaccine "{said}". Please write it like MR-1.')
    ready = [code for code in family if work.dose_states.get(code) == "eligible"]
    if len(ready) == 1:
        return ready[0]
    if len(family) == 1:
        return family[0]
    if work.dose_states:
        raise Unclear(f"U-WIN is not offering any {said} dose in this session. Which dose do you mean?")
    raise Unclear(f"Which {said} dose do you mean? For example {family[0]}.")


def check_new_dose(code: str, day: date | None, work: Work, session_date: date | None) -> date:
    """The date to write. Without one, she means the open session."""
    if session_date is None:
        raise Unclear("I cannot read the session's date, so I cannot add a dose.")
    if day and day > session_date:
        raise Unclear(f"{show(day)} is after this session's date ({show(session_date)}).")
    if day and day != session_date:
        return day  # an older dose, or a corrected date
    if code in work.saved:
        raise Unclear(f"{code} is already saved in U-WIN, so there is nothing to add.")
    if work.dose_states and work.dose_states.get(code) != "eligible":
        raise Unclear(f"U-WIN is not accepting {code} in this session, so I cannot add it.")
    return session_date


def describe_change(add: Doses, leave_out: list[str]) -> str:
    lines = [f"➕ {code}: given on {show(day)}" for code, day in add.items() if day]
    if leave_out:
        lines.append(f"➖ Leave out: {listed(leave_out)}")
    return "I understood:\n" + "\n".join(lines) + "\n\nIs this right?"
