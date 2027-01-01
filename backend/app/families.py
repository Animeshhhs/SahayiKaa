"""The children of one village, and what is due for each. Used by the ASHA side."""

from datetime import date, datetime, timedelta

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.demo_cards import INDIA
from app.models import Child, Contact, User
from app.playbook import Card, Doses, equal_name, same_name
from app.schedule import DueDose, due_doses

VISITS = {
    "reminded": "Reminded the family",
    "will_come": "They will come",
    "not_home": "Nobody at home",
    "refused": "They refused",
    "moved_away": "They have moved away",
}
ORDER = ["overdue", "due", "soon", "ask_anm", "nothing_due"]


class FamilyChild(BaseModel):
    """One line in the ASHA's list."""

    id: int
    name: str
    mother_name: str
    phone: str
    birth_date: date
    due: list[DueDose]
    status: str
    last_sms: date | None = None
    last_visit: date | None = None
    last_visit_result: str = ""


def today_in_india() -> date:
    return datetime.now(INDIA).date()


def as_doses(saved: dict) -> Doses:
    return {dose: date.fromisoformat(day) if day else None for dose, day in saved.items()}


def children_of(user: User, db: Session) -> list[FamilyChild]:
    """Only the children in this user's own village, the most urgent first."""
    today = today_in_india()
    lines = []
    for child in db.scalars(select(Child).where(Child.area == user.area)):
        due = due_doses(child.birth_date, as_doses(child.doses), today)
        statuses = [dose.status for dose in due]
        line = FamilyChild(
            id=child.id,
            name=child.name,
            mother_name=child.mother_name,
            phone=child.phone,
            birth_date=child.birth_date,
            due=due,
            status=next((status for status in ORDER if status in statuses), "nothing_due"),
        )
        contacts = select(Contact).where(Contact.child_id == child.id).order_by(Contact.day)
        for contact in db.scalars(contacts):
            if contact.kind == "sms":
                line.last_sms = contact.day
            else:
                line.last_visit = contact.day
                line.last_visit_result = VISITS.get(contact.text, "")
        lines.append(line)
    return sorted(lines, key=lambda line: (ORDER.index(line.status), line.name))


def find_child(family: list[Child], name: str) -> Child | None:
    """The same child from an earlier visit. `family` has the same phone and birth date.

    The name comes from U-WIN, so it is spelled the same every time. Twins have different names
    there, so a name that is only similar is never enough.
    """
    exact = [child for child in family if equal_name(child.name, name)]
    first_name = [child for child in family if same_name(child.name, name)]
    if exact or len(first_name) == 1:
        return (exact or first_name)[0]
    # A newborn is "Baby of Lata" until the child gets a name.
    if len(family) == 1 and family[0].name.lower().startswith("baby of"):
        return family[0]
    return None


def record_doses(card: Card, user: User, db: Session) -> Child | None:
    """The ANM's entry is saved in U-WIN, so the ASHA's list must know the new doses."""
    if card.kind != "child" or not (card.phone and card.birth_date):
        return None
    same_family = select(Child).where(
        Child.area == user.area, Child.phone == card.phone, Child.birth_date == card.birth_date
    )
    name = card.child_name or f"Baby of {card.mother_name}"
    child = find_child(list(db.scalars(same_family)), name)
    if child is None:
        child = Child(
            area=user.area,
            name=name,
            mother_name=card.mother_name,
            phone=card.phone,
            birth_date=card.birth_date,
            doses={},
        )
        db.add(child)
    elif child.name.lower().startswith("baby of") or len(name.split()) > len(child.name.split()):
        child.name = name  # the baby got a name, or the last name is known now
    new = {dose: day.isoformat() if day else None for dose, day in card.doses.items()}
    # A known date is never replaced by "not known".
    child.doses = child.doses | {d: day for d, day in new.items() if day or d not in child.doses}
    return child


def write_sms(child: FamilyChild, language: str) -> str:
    """A fixed text, not AI, so it can never contain a wrong vaccine or advice."""
    doses = ", ".join(dose.dose for dose in child.due if dose.status != "ask_anm")
    if not doses:
        return ""
    texts = {
        "hindi": f"नमस्ते। {child.name} का टीका ({doses}) लगना है। कृपया अगले टीकाकरण सत्र में "
        "बच्चे और टीकाकरण कार्ड के साथ आएं। - आपकी आशा",
        "hinglish": f"Namaste. {child.name} ka teeka ({doses}) lagna hai. Kripya agle session mein "
        "bachche aur teekakaran card ke saath aayein. - Aapki ASHA",
        "english": f"Namaste. {child.name} needs vaccines ({doses}). Please come to the next "
        "vaccination session with the child and the card. - Your ASHA",
    }
    return texts.get(language, texts["hindi"])


def demo_children(area: str) -> list[Child]:
    """Made-up families. Their ages are counted from today, so something is always due."""
    today = today_in_india()

    def child(name, mother, phone, weeks_old, **weeks) -> Child:
        born = today - timedelta(weeks=weeks_old)
        doses = {
            dose.replace("_", "-"): (born + timedelta(weeks=week)).isoformat()
            for week, codes in ((int(key[1:]), value) for key, value in weeks.items())
            for dose in codes.split(", ")
        }
        return Child(
            area=area, name=name, mother_name=mother, phone=phone, birth_date=born, doses=doses
        )

    birth = "BCG, OPV-0, Hep B-0"
    six = "OPV-1, RVV-1, fIPV-1, PCV-1, Penta-1"
    ten = "OPV-2, RVV-2, Penta-2"
    return [
        child("Anaya Demo", "Kavita Demo", "5550030001", 16, w0=birth, w6=six),
        child("Ishaan Demo", "Priya Demo", "5550030002", 6, w0=birth),
        child("Tara Demo", "Neelam Demo", "5550030003", 9, w0=birth, w6=six),
        child("Vihaan Demo", "Asha Kumari Demo", "5550030004", 7, w0="OPV-0, BCG", w6=six),
        child("Diya Demo", "Meena Demo", "5550030005", 11, w0=birth, w6=six, w10=ten),
    ]
