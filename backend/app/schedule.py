"""Works out which vaccines are due. Plain rules from the printed card, no AI.

This table must be checked against the official schedule before real use (docs/design.md, 8).
"""

import calendar
from datetime import date, timedelta
from typing import Literal

from pydantic import BaseModel

from app.playbook import DOSE_ORDER, Doses

BIRTH_DOSES = {"OPV-0", "Hep B-0", "BCG"}
WEEKS = {
    6: ["OPV-1", "RVV-1", "fIPV-1", "PCV-1", "Penta-1"],
    10: ["OPV-2", "RVV-2", "Penta-2"],
    14: ["OPV-3", "RVV-3", "fIPV-2", "PCV-2", "Penta-3"],
}
MONTHS = {
    9: ["Vit A-1", "fIPV-3", "PCV-Booster", "MR-1", "JE-1"],
    16: ["OPV - Booster", "Vit A-2", "MR-2", "JE-2", "DPT Booster-1"],
    **{24 + 6 * i: [f"Vit A-{3 + i}"] for i in range(7)},  # 2 to 5 years, every 6 months
}
MONTHS[60] = [*MONTHS[60], "DPT Booster-2"]

# A child who has all of these is fully vaccinated, so nothing more is due and no reminder is
# sent. The ANM decided this. Later doses (Vit A-3 to A-9, DPT Booster-2) are then not followed.
LAST_DOSES = {"MR-2", "JE-2", "OPV - Booster", "DPT Booster-1", "Vit A-2"}

SOON = timedelta(weeks=2)
OVERDUE = timedelta(weeks=4)  # after the due date
# Some vaccines have an upper age limit that is not on the card, so the ANM must decide.
TOO_LATE = timedelta(weeks=26)
GAP = timedelta(weeks=4)  # the least time between two doses of the same vaccine

Status = Literal["overdue", "due", "soon", "ask_anm"]


class DueDose(BaseModel):
    dose: str
    due: date
    status: Status


def add_months(day: date, months: int) -> date:
    """31 August + 6 months is 28 February, because 31 February does not exist."""
    year, month = divmod(day.month - 1 + months, 12)
    year, month = day.year + year, month + 1
    return date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


def due_date(dose: str, born: date) -> date:
    for weeks, doses in WEEKS.items():
        if dose in doses:
            return born + timedelta(weeks=weeks)
    for months, doses in MONTHS.items():
        if dose in doses:
            return add_months(born, months)
    return born


def fully_vaccinated(given: Doses) -> bool:
    return LAST_DOSES <= given.keys()


def next_doses(born: date, given: Doses) -> list[tuple[str, date]]:
    """The next dose of each vaccine and its due date, however far away."""
    if fully_vaccinated(given):
        return []
    found = []
    for series in DOSE_ORDER:
        done = [number for number, dose in enumerate(series) if dose in given]
        upcoming = done[-1] + 1 if done else 0
        if upcoming == len(series):
            continue
        dose, day = series[upcoming], due_date(series[upcoming], born)
        before = given[series[upcoming - 1]] if done else None
        if before:
            # After a late dose, the next one also moves.
            day = max(day, add_months(before, 6) if "Vit A" in dose else before + GAP)
        found.append((dose, day))
    return found


def next_due(born: date, given: Doses, today: date) -> date | None:
    """The earliest due date, without the doses that only the ANM can decide about."""
    days = [
        day
        for dose, day in next_doses(born, given)
        if dose not in BIRTH_DOSES and today <= day + TOO_LATE
    ]
    return min(days, default=None)


def due_doses(born: date, given: Doses, today: date) -> list[DueDose]:
    """The next dose of each vaccine, if it is due now or soon.

    If a later dose was given but an earlier one is missing, the ANM must check the record.
    """
    if fully_vaccinated(given):
        return []
    found = []
    for series in DOSE_ORDER:
        last = max((number for number, dose in enumerate(series) if dose in given), default=0)
        found += [
            DueDose(dose=dose, due=due_date(dose, born), status="ask_anm")
            for dose in series[:last]
            if dose not in given
        ]
    for missing, day in next_doses(born, given):
        if day > today + SOON:
            continue
        if missing in BIRTH_DOSES or today > day + TOO_LATE:
            status = "ask_anm"
        elif today > day + OVERDUE:
            status = "overdue"
        else:
            status = "due" if today >= day else "soon"
        found.append(DueDose(dose=missing, due=day, status=status))
    return found
