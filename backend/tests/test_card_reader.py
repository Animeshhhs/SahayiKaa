import json
import logging

import time

import httpx
import pytest

from app import card_reader
from app.config import settings
from app.playbook import KNOWN_DOSES

PHOTO = "/9j/4AAQSkZJRg=="  # every JPEG starts with /9j/ in base64
BODY = {"photos": [PHOTO]}


@pytest.fixture
def gemini(monkeypatch):
    """Pretends to be Google. Returns the requests that were sent."""
    monkeypatch.setattr(settings, "gemini_api_key", "test-key")
    sent = []

    def answer_with(status=200, reading=None, text=None, error=None):
        def post(url, **request):
            sent.append(request)
            if error:
                raise error
            content = [{"type": "text", "text": text or json.dumps(reading)}]
            steps = [{"type": "thought"}, {"type": "model_output", "content": content}]
            usage = {"total_input_tokens": 1500, "total_output_tokens": 300}
            return httpx.Response(status, json={"steps": steps, "usage": usage})

        monkeypatch.setattr(card_reader.httpx, "post", post)
        return sent

    return answer_with


def read(client, body):
    """Start a reading and collect its result, as the extension does."""
    started = client.post("/api/anm/read-card", json=body).json()
    return client.post("/api/anm/read-card/result", json=started)


def reading(**changes):
    return card_reader.pretend_reading().model_dump() | changes


def test_gender_is_empty_when_it_is_not_written():
    assert card_reader.CardReading(**reading(gender="Not written")).gender == ""
    assert card_reader.CardReading(**reading(gender="Male")).gender == "Male"


def test_only_the_anm_can_read_cards(client, login):
    assert client.post("/api/anm/read-card", json=BODY).status_code == 401
    login("asha")
    assert client.post("/api/anm/read-card", json=BODY).status_code == 403


def test_says_when_the_reading_is_pretend(client, login):
    login("anm")
    result = read(client, BODY).json()
    assert result["pretend"] is True
    # Made-up numbers only: real mobiles never start with 5, real Aadhaar never with 1.
    assert result["reading"]["phone"][0] == "5" and result["reading"]["aadhaar"][0] == "1"
    assert {dose["dose"] for dose in result["reading"]["doses"]} <= KNOWN_DOSES


def test_sends_the_photo_and_asks_google_not_to_keep_it(client, login, gemini):
    sent = gemini(reading=reading(child_name="Kiran Demo"))
    login("anm")
    result = read(client, {"photos": [PHOTO, PHOTO]}).json()
    assert result["pretend"] is False and result["reading"]["child_name"] == "Kiran Demo"
    body = sent[0]["json"]
    assert body["store"] is False
    assert [part["type"] for part in body["input"]] == ["text", "image", "image"]


@pytest.mark.parametrize(
    "answer, status, words",
    [
        ({"status": 429, "reading": {}}, 429, "limit"),
        ({"status": 503, "reading": {}}, 503, "busy"),
        ({"status": 500, "reading": {}}, 502, "could not read"),
        ({"error": httpx.ReadTimeout("slow")}, 504, "too long"),
        ({"error": httpx.ConnectError("offline")}, 502, "internet"),
        ({"text": "not json"}, 502, "not clear"),
        ({"reading": {"child_name": "Only this"}}, 502, "not clear"),
        ({"reading": reading(is_vaccine_card=False)}, 422, "vaccine card"),
    ],
)
def test_explains_every_failure(client, login, gemini, answer, status, words):
    gemini(**answer)
    login("anm")
    response = read(client, BODY)
    assert response.status_code == status and words in response.json()["detail"]


def test_logs_the_time_but_nothing_from_the_card(client, login, gemini, caplog):
    caplog.set_level(logging.INFO)
    login("anm")
    gemini(reading=reading())
    read(client, BODY)
    gemini(text='{"aadhaar": "100000000188", "child_name": "Meera Demo"')
    read(client, BODY)
    assert "result=ok" in caplog.text and "tokens_in=1500" in caplog.text
    assert "result=failed" in caplog.text
    for private in ("100000000188", "5550010088", "Meera", PHOTO, "test-key"):
        assert private not in caplog.text


@pytest.mark.parametrize("photos", [[], [PHOTO] * 5, ["not a photo"]])
def test_refuses_anything_that_is_not_one_to_four_photos(client, login, photos):
    login("anm")
    assert client.post("/api/anm/read-card", json={"photos": photos}).status_code == 422


def test_a_slow_reading_is_collected_later_and_only_by_its_owner(monkeypatch):
    def slow(photos, backup):
        time.sleep(0.3)
        return card_reader.CardResult(reading=card_reader.pretend_reading(), pretend=True)

    monkeypatch.setattr(card_reader, "read_card", slow)
    reading_id = card_reader.start_reading(1, [PHOTO])
    assert card_reader.get_reading(1, reading_id, wait=0.01) is None  # not ready yet
    with pytest.raises(card_reader.ReadingFailed):
        card_reader.get_reading(2, reading_id)  # another user
    assert card_reader.get_reading(1, reading_id).pretend
    with pytest.raises(card_reader.ReadingFailed):
        card_reader.get_reading(1, reading_id)  # nothing is kept after it is collected


@pytest.fixture
def groq(monkeypatch):
    """Pretends to be Groq. Returns the requests that were sent."""
    monkeypatch.setattr(settings, "gemini_api_key", "test-key")
    monkeypatch.setattr(settings, "groq_api_key", "groq-key")
    sent = []

    def answer_with(status=200, content=None):
        def post(url, **request):
            sent.append((url, request))
            usage = {"prompt_tokens": 3000, "completion_tokens": 500}
            choices = [{"message": {"content": content or json.dumps(reading())}}]
            return httpx.Response(status, json={"choices": choices, "usage": usage})

        monkeypatch.setattr(card_reader.httpx, "post", post)
        return sent

    return answer_with


def test_the_backup_is_used_only_when_asked_and_is_labelled(client, login, groq, caplog):
    caplog.set_level(logging.INFO)
    sent = groq()
    login("anm")
    result = read(client, BODY | {"backup": True}).json()
    assert result["backup"] is True and result["pretend"] is False
    # She must always compare the two numbers, even when the AI was sure.
    assert {"phone", "aadhaar"} <= set(result["reading"]["unsure"])
    assert [url for url, _ in sent] == [card_reader.GROQ_URL]
    assert "qwen" in caplog.text and "tokens_in=3000" in caplog.text
    assert "100000000188" not in caplog.text and "groq-key" not in caplog.text

    read(client, BODY)  # not asked for, so it goes to Google and never to Groq
    assert sent[-1][0] == card_reader.GEMINI_URL


@pytest.mark.parametrize(
    "answer, status, words",
    [
        ({"status": 429}, 429, "backup AI is reached"),
        ({"status": 503}, 503, "backup AI is busy"),
        ({"content": "not json"}, 502, "not clear"),
    ],
)
def test_explains_when_the_backup_fails(client, login, groq, answer, status, words):
    groq(**answer)
    login("anm")
    response = read(client, BODY | {"backup": True})
    assert response.status_code == status and words in response.json()["detail"]


def test_says_when_there_is_no_backup(client, login, gemini):
    gemini(reading=reading())
    login("anm")
    assert "not set up" in read(client, BODY | {"backup": True}).json()["detail"]
