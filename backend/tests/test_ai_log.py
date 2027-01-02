"""The AI log: every call is written down, and nothing personal is in it."""

from datetime import datetime, timedelta, timezone

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app import agents, ai_log, card_reader
from app.card_reader import ReadingFailed
from app.config import settings
from app.models import AiCall


@pytest.fixture
def calls(db, monkeypatch):
    """Writes to the test's own database. Returns the rows."""
    monkeypatch.setattr(ai_log, "SessionLocal", sessionmaker(db.get_bind()))
    monkeypatch.setattr(settings, "groq_api_key", "test-key")
    monkeypatch.setattr(settings, "gemini_api_key", "test-key")
    return lambda: db.scalars(select(AiCall).order_by(AiCall.id)).all()


def answer_with(monkeypatch, status, body):
    monkeypatch.setattr(
        card_reader.httpx, "post", lambda url, **request: httpx.Response(status, json=body)
    )


CHAT = {
    "choices": [{"message": {"content": "Aarav Demo is next."}}],
    "usage": {"prompt_tokens": 1_000_000, "completion_tokens": 100_000, "total_tokens": 1_100_000},
}


def test_writes_down_time_tokens_and_cost_but_no_words(calls, monkeypatch):
    answer_with(monkeypatch, 200, CHAT)
    agents.ask_model([{"role": "user", "content": "Who is next? 5550010088"}], [])
    (call,) = calls()
    assert (call.task, call.model, call.result) == ("chat", settings.groq_chat_model, "ok")
    assert (call.tokens_in, call.tokens_out) == (1_000_000, 100_000)
    assert call.cost == pytest.approx(0.33 + 0.071)
    everything = " ".join(str(value) for value in vars(call).values())
    assert "Aarav" not in everything and "5550010088" not in everything


@pytest.mark.parametrize(
    "status, body, result",
    [
        (429, {}, "limit reached"),
        (503, {}, "busy"),
        (500, {}, "failed"),
        (200, {"choices": []}, "failed"),
        (200, [], "failed"),
    ],
)
def test_failed_calls_are_written_down_too(calls, monkeypatch, status, body, result):
    answer_with(monkeypatch, status, body)
    with pytest.raises(ReadingFailed):
        agents.ask_model([], [])
    with pytest.raises(ReadingFailed):
        card_reader.read_card(["/9j/"])
    assert [(call.task, call.result) for call in calls()] == [("chat", result), ("card", result)]


def test_thinking_is_paid_and_an_unclear_answer_still_costs(calls, monkeypatch):
    usage = {"total_input_tokens": 1500, "total_output_tokens": 300, "total_thought_tokens": 200}
    answer_with(monkeypatch, 200, {"steps": [], "usage": usage})
    with pytest.raises(ReadingFailed):
        card_reader.read_card(["/9j/"])
    (call,) = calls()
    assert call.result == "failed"
    assert (call.tokens_in, call.tokens_out) == (1500, 500)
    assert call.cost == pytest.approx((1500 * 0.30 + 500 * 2.50) / 1_000_000)


def test_every_model_in_use_has_a_price():
    models = {type(settings).model_fields[name].default for name in MODEL_SETTINGS}
    assert models <= set(ai_log.PRICES)
    assert ai_log.cost_of("a new model", 10, 10) is None


MODEL_SETTINGS = ("gemini_model", "groq_model", "groq_chat_model")


def test_a_broken_log_never_stops_the_ai(monkeypatch):
    monkeypatch.setattr(settings, "groq_api_key", "test-key")
    answer_with(monkeypatch, 200, CHAT)  # the log has no database here
    message, tokens = agents.ask_model([], [])
    assert message["content"] and tokens == 1_100_000


def test_the_page_adds_up_the_calls_and_only_the_anm_sees_it(client, login, db):
    now = datetime.now(timezone.utc)

    def call(**changes):
        normal = {"at": now, "task": "chat", "model": "m", "result": "ok", "seconds": 1.0}
        return AiCall(**normal | {"tokens_in": 10, "tokens_out": 5, "cost": 0.5} | changes)

    db.add_all([call(), call(seconds=3.0, result="busy", cost=None), call(task="card")])
    db.add(call(at=now - timedelta(days=10)))  # too old for the last 7 days
    db.commit()

    assert client.get("/api/anm/ai-log").status_code == 401
    login("asha")
    assert client.get("/api/anm/ai-log").status_code == 403
    login("anm")
    page = client.get("/api/anm/ai-log").json()
    card, chat = page["groups"]
    assert (card["task"], card["calls"], card["errors"]) == ("card", 1, 0)
    assert (chat["calls"], chat["errors"], chat["seconds"]) == (2, 1, 2.0)
    assert (chat["tokens"], chat["cost"]) == (30, 0.5)
    assert len(page["recent"]) == 3 and page["recent"][0]["at"].endswith("Z")
    assert len(client.get("/api/anm/ai-log?days=30").json()["recent"]) == 4
    assert client.get("/api/anm/ai-log?days=0").status_code == 422
