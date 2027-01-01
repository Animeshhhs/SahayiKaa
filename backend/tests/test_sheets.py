"""A small pretend Google. No real Google account is ever used here."""

import logging
from datetime import timedelta
from urllib.parse import parse_qs, urlparse

import httpx
import pytest

from app import sheets
from app.config import settings
from app.families import today_in_india
from app.models import GoogleConnection, SheetRow

SECRET_TOKEN = "refresh-secret"


class PretendGoogle:
    def __init__(self):
        self.lines = {}  # sheet id -> its lines
        self.problems = []  # what the next requests to the Sheet do: a status, or "lost"
        self.scope = sheets.SCOPE
        self.access_ended = False
        self.sent = []

    def request(self, method, url, headers=None, timeout=None, data=None, json=None):
        self.sent.append((method, url, data or json))
        reply = lambda status, body={}: httpx.Response(status, json=body)  # noqa: E731
        if url == sheets.TOKENS:
            if self.access_ended:
                return reply(400, {"error": "invalid_grant"})
            token = {"access_token": "one-hour", "scope": self.scope}
            if data["grant_type"] == "authorization_code":
                token["refresh_token"] = SECRET_TOKEN
            else:
                assert data["refresh_token"] == SECRET_TOKEN
            return reply(200, token)
        assert headers["Authorization"] == "Bearer one-hour"
        if url == sheets.SHEETS:
            cells = json["sheets"][0]["data"][0]["rowData"][0]["values"]
            sheet = f"sheet{len(self.lines) + 1}"
            self.lines[sheet] = [[cell["userEnteredValue"]["stringValue"] for cell in cells]]
            return reply(200, {"spreadsheetId": sheet})

        sheet = url.split("/spreadsheets/")[1].split("/")[0]
        if sheet not in self.lines:
            return reply(404)
        lines = self.lines[sheet]
        if method == "GET":
            return reply(200, {"valueRanges": [{"values": lines[:1]}, {"values": [r[:1] for r in lines]}]})
        problem = self.problems.pop(0) if self.problems else None
        if isinstance(problem, int):
            return reply(problem)
        if method == "PUT":  # null leaves a cell as it is, as in the real Google
            number = int(url.split("%21A")[1].split("%3A")[0]) - 1
            new = json["values"][0]
            lines[number] = [old if cell is None else cell for old, cell in zip(lines[number], new)]
        else:
            lines += json["values"]
        if problem == "lost":  # Google saved the row, but its answer never came
            raise httpx.ReadTimeout("slow")
        return reply(200)


@pytest.fixture
def google(monkeypatch):
    pretend = PretendGoogle()
    monkeypatch.setattr(sheets.httpx, "request", pretend.request)
    monkeypatch.setattr(sheets.httpx, "post", lambda url, **body: pretend.sent.append(url))
    monkeypatch.setattr(sheets, "WAITS", [0, 0, 0])
    monkeypatch.setattr(settings, "google_client_id", "our-id")
    monkeypatch.setattr(settings, "google_client_secret", "our-secret")
    return pretend


def page(client):
    return client.get("/api/anm/sheets").json()


def connect(client):
    state = parse_qs(urlparse(page(client)["connect_url"]).query)["state"][0]
    return client.post("/api/anm/sheets/connect", json={"code": "once", "state": state})


def finish_card(client, card_id="card", name="Meera Demo", aadhaar="100000000188", **more):
    today = today_in_india()
    born = today - timedelta(weeks=10)
    doses = {"BCG": str(born), "Penta-1": str(born + timedelta(weeks=6))}
    doses |= {"OPV-2": str(today), "Penta-2": str(today)} | more.get("doses", {})
    entered = more.get("entered", ["OPV-2", "Penta-2"])
    card = {"child_name": name, "phone": "5550010088", "birth_date": str(born), "doses": doses}
    body = {"id": card_id, "card": card, "aadhaar": aadhaar, "entered": entered}
    assert client.post("/api/anm/cards/done", json=body).status_code == 200
    return next((row["id"] for row in page(client)["rows"] if row["name"] == name), None)


@pytest.fixture
def ready(client, login, google):
    """She is connected, and one entry waits."""
    login("anm")
    assert connect(client).status_code == 204
    return finish_card(client)


def add(client, row):
    return client.post(f"/api/anm/sheets/rows/{row}")


def test_asks_google_only_for_our_own_files(client, login, google):
    login("anm")
    question = parse_qs(urlparse(page(client)["connect_url"]).query)
    assert question["scope"] == ["https://www.googleapis.com/auth/drive.file"]
    assert "our-secret" not in str(question)


def test_nothing_is_written_before_her_tap(client, google, ready):
    assert google.lines["sheet1"] == [sheets.HEADER]
    assert add(client, ready).status_code == 204
    line = google.lines["sheet1"][1]
    today = f"{today_in_india():%d/%m/%Y}"
    assert len(line) == len(sheets.HEADER)
    assert line[:4] == [ready, "Meera Demo", "5550010088", "100000000188"]
    assert line[5] == f"OPV-2 ({today}), Penta-2 ({today})", "only what was entered now"
    assert page(client)["rows"][0]["added_at"]


def test_a_later_visit_changes_the_childs_own_row(client, google, ready):
    add(client, finish_card(client, "other", "Kiran Demo"))
    add(client, ready)
    # The card of the next visit has no Aadhaar number, and an older dose was missing in U-WIN.
    born = today_in_india() - timedelta(weeks=10)
    old = {"RVV-1": str(born + timedelta(weeks=6))}
    assert finish_card(client, "next", aadhaar="", doses=old, entered=["RVV-1"]) == ready
    row = next(row for row in page(client)["rows"] if row["id"] == ready)
    assert row["added_at"] is None, "nothing is changed in the Sheet before her tap"
    google.problems = ["lost"]
    assert add(client, ready).status_code == 204
    header, kiran, meera = google.lines["sheet1"]
    assert (kiran[1], meera[1], meera[3]) == ("Kiran Demo", "Meera Demo", "100000000188")
    assert meera[5].startswith("RVV-1 (") and "OPV-2 (" in meera[5] and "BCG" not in meera[5]


def test_no_row_when_every_dose_was_already_in_uwin(client, login, google):
    login("anm")
    assert finish_card(client, entered=[]) is None


def test_the_same_entry_is_prepared_and_added_only_once(client, google, ready):
    assert finish_card(client) == ready and len(page(client)["rows"]) == 1
    assert add(client, ready).status_code == add(client, ready).status_code == 204
    assert len(google.lines["sheet1"]) == 2


def test_a_lost_answer_does_not_add_the_row_twice(client, google, ready):
    google.problems = ["lost"]
    assert add(client, ready).status_code == 204
    assert len(google.lines["sheet1"]) == 2


def test_a_busy_google_is_tried_again_three_times(client, google, ready):
    google.problems = [503, 429]
    assert add(client, ready).status_code == 204
    other = finish_card(client, "other", "Kiran Demo")
    google.problems = [500, 500, 500]
    response = add(client, other)
    assert response.status_code == 503 and "not added" in response.json()["detail"]
    assert page(client)["rows"][0]["added_at"] is None
    assert add(client, other).status_code == 204  # "Try again"
    assert len(google.lines["sheet1"]) == 3


def test_ended_access_asks_her_to_connect_again(client, google, ready):
    google.access_ended = True
    before = len(google.sent)
    assert "connect Google again" in add(client, ready).json()["detail"]
    assert len(google.sent) == before + 1, "it must not try again by itself"
    assert page(client)["sheet_url"] == ""
    google.access_ended = False
    assert connect(client).status_code == add(client, ready).status_code == 204
    assert list(google.lines) == ["sheet1"], "the same Sheet is used again"


def test_a_changed_or_deleted_sheet_is_not_written(client, google, ready):
    google.lines["sheet1"][0] = ["Something", "else"]
    assert "columns were changed" in add(client, ready).json()["detail"]
    assert len(google.lines["sheet1"]) == 1
    google.lines.clear()
    assert "not found" in add(client, ready).json()["detail"]


def test_the_token_is_encrypted_and_logs_have_no_names(client, db, google, ready, caplog):
    caplog.set_level(logging.INFO)
    assert SECRET_TOKEN not in db.query(GoogleConnection).one().token
    add(client, ready)
    assert f"entry={ready} result=added tries=1" in caplog.text
    assert "Meera" not in caplog.text and SECRET_TOKEN not in caplog.text


def test_our_copy_of_the_aadhaar_is_encrypted_and_then_deleted(client, db, google, ready, caplog):
    caplog.set_level(logging.INFO)
    row = db.query(SheetRow).one()
    assert row.aadhaar and "100000000188" not in row.aadhaar
    assert "100000000188" not in client.get("/api/anm/sheets").text
    google.problems = [500, 500, 500]
    add(client, ready)
    assert row.aadhaar, "it is still needed for the next try"
    add(client, ready)
    assert row.aadhaar is None and "100000000188" not in caplog.text


def test_a_card_without_aadhaar_or_without_our_google_secret(client, db, google, ready, monkeypatch):
    add(client, finish_card(client, "none", "Kiran Demo", aadhaar=""))
    assert google.lines["sheet1"][1][3] == ""
    monkeypatch.setattr(settings, "google_client_secret", "")
    assert db.get(SheetRow, finish_card(client, "early", "Tara Demo")).aadhaar is None


def test_disconnecting_forgets_the_token(client, db, google, ready):
    assert client.delete("/api/anm/sheets/connect").status_code == 204
    assert sheets.REVOKE in google.sent
    assert db.query(GoogleConnection).one().token is None
    assert add(client, ready).status_code == 409


def test_a_wrong_state_or_a_refused_scope_is_not_connected(client, login, db, google):
    login("anm")
    body = {"code": "once", "state": "someone-else"}
    assert client.post("/api/anm/sheets/connect", json=body).status_code == 400
    google.scope = "openid"
    assert connect(client).status_code == 409
    assert db.query(GoogleConnection).count() == 0


def test_only_the_anm_and_only_her_own_rows(client, login, db, google):
    assert client.get("/api/anm/sheets").status_code == 401
    login("asha")
    assert client.get("/api/anm/sheets").status_code == add(client, "x").status_code == 403
    today = today_in_india()
    db.add(SheetRow(id="hers", user_id=2, name="Other", doses={"BCG": str(today)}))
    db.commit()
    login("anm")
    assert page(client)["rows"] == [] and add(client, "hers").status_code == 404
