"""Made-up cards for trying the extension, until card upload and AI reading are built.

They match the made-up patients on the practice U-WIN site.
"""

from datetime import date, datetime, timedelta, timezone

from pydantic import BaseModel

from app.playbook import Card, Doses

INDIA = timezone(timedelta(hours=5, minutes=30))


class QueueItem(BaseModel):
    id: str
    note: str  # what this card is good for practising
    card: Card
    # Only for the search box. The extension keeps it and never sends it back.
    aadhaar: str = ""


def doses(codes: str, day: date | None) -> Doses:
    return {code.strip(): day for code in codes.split(",")}


def demo_queue() -> list[QueueItem]:
    today = datetime.now(INDIA).date()  # the server's own clock may not be on Indian time
    # Old enough for the third dose (14 weeks), however late in the year this runs.
    born = today - timedelta(weeks=15)
    ten_weeks = born + timedelta(weeks=10)

    return [
        QueueItem(
            id="new-baby",
            note="Not in U-WIN yet. Came for Penta-3.",
            aadhaar="100000000199",
            card=Card(
                has_aadhaar=True,
                phone="5550010099",
                child_name="Aarav Demo",
                birth_date=born,
                gender="Male",
                mother_name="Lata Demo",
                father_name="Mohan Demo",
                birth_weight="2.8",
                village="DEMO TOLA 1",
                asha="5550020001-Asha Demo One",
                doses=doses("BCG, OPV-0, Hep B-0", born)
                | doses("OPV-1, RVV-1, fIPV-1, PCV-1, Penta-1", born + timedelta(weeks=6))
                | doses("OPV-2, RVV-2, Penta-2", ten_weeks)
                | doses("Penta-3", today),
            ),
        ),
        QueueItem(
            id="returning-child",
            note="In U-WIN as Puja. Some older doses were never entered.",
            aadhaar="100000000101",
            card=Card(
                has_aadhaar=True,
                phone="5550010001",
                child_name="Pooja Kumari",
                birth_date=date(2025, 8, 12),
                gender="Female",
                mother_name="Sunita Devi",
                doses=doses("MR-1, JE-1, Vit A-1, PCV-Booster, fIPV-3", date(2026, 5, 15))
                | doses("DPT Booster-1", today),
            ),
        ),
        QueueItem(
            id="twin",
            note="One of twins. Choose the right brother.",
            card=Card(
                phone="5550010002",
                child_name="Rohan Kumar",
                birth_date=date(2026, 9, 15),
                gender="Male",
                mother_name="Rekha Devi",
                doses=doses("OPV-2, RVV-2, Penta-2", today),
            ),
        ),
    ]
