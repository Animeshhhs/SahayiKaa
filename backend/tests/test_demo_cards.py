import re
from datetime import datetime

from app.demo_cards import INDIA, demo_queue
from app.playbook import Page, check_card


def test_demo_cards_are_made_up_and_have_no_mistakes():
    today = datetime.now(INDIA).date()
    for item in demo_queue():
        # Real mobile numbers never start with 5, and real Aadhaar numbers never with 1.
        assert re.fullmatch(r"5\d{9}", item.card.phone)
        assert item.aadhaar == "" or re.fullmatch(r"1\d{11}", item.aadhaar)
        assert item.card.has_aadhaar == bool(item.aadhaar)
        assert check_card(item.card, today, Page.SESSION) is None


def test_only_the_anm_sees_the_queue(client, login):
    assert client.get("/api/anm/cards").status_code == 401
    login("asha")
    assert client.get("/api/anm/cards").status_code == 403
    login("anm")
    assert len(client.get("/api/anm/cards").json()) == 3
