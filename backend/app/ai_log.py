"""Writes down every AI call: how long it took, its tokens, its cost and if it failed.

Nothing that anyone wrote, and nothing from a card, is kept here. Only numbers.
"""

import logging
import time
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, field_validator
from sqlalchemy import case, func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.db import SessionLocal, get_db
from app.models import AiCall, Role
from app.security import require_role

log = logging.getLogger("sahayika.ai")
router = APIRouter(prefix="/api/anm")

# US dollars for one million tokens: (sent, received). These are the normal prices. On the free
# plans nothing is paid. Read on 2 January 2027 from:
# https://ai.google.dev/gemini-api/docs/pricing and https://console.groq.com/docs/models
PRICES = {
    "gemini-3.5-flash-lite": (0.30, 2.50),
    "qwen/qwen3.8-27b": (0.80, 4.00),
    "openai/gpt-oss-120b": (0.33, 0.71),
}
# The number that an error gives -> the word in the log.
REASONS = {429: "limit reached", 503: "busy", 504: "too slow"}


def cost_of(model: str, tokens_in: int, tokens_out: int) -> float | None:
    """In dollars, or None if the price of this model is not known."""
    if model not in PRICES:
        return None
    price_in, price_out = PRICES[model]
    return (tokens_in * price_in + tokens_out * price_out) / 1_000_000


def count_tokens(call: AiCall, answer) -> None:
    """Google and Groq use different names. The AI's "thinking" is paid like its answer."""
    usage = answer.get("usage") if isinstance(answer, dict) else None
    if not isinstance(usage, dict):
        return
    call.tokens_in = usage.get("total_input_tokens") or usage.get("prompt_tokens") or 0
    call.tokens_out = (usage.get("total_output_tokens") or usage.get("completion_tokens") or 0) + (
        usage.get("total_thought_tokens") or 0
    )


@contextmanager
def log_call(task: str, model: str):
    """Put this around one AI call. It is written down even if the call fails."""
    call = AiCall(task=task, model=model, result="ok", tokens_in=0, tokens_out=0)
    started = time.monotonic()
    try:
        yield call
    except Exception as problem:
        # Only a fixed word, because an error's own text could repeat what was sent.
        call.result = REASONS.get(getattr(problem, "status", None), "failed")
        raise
    finally:
        call.seconds = round(time.monotonic() - started, 1)
        call.cost = cost_of(model, call.tokens_in, call.tokens_out)
        log.info(
            "ai_call task=%s result=%s model=%s seconds=%.1f tokens_in=%d tokens_out=%d",
            call.task,
            call.result,
            call.model,
            call.seconds,
            call.tokens_in,
            call.tokens_out,
        )
        save(call)


def save(call: AiCall) -> None:
    """If the log cannot be written, she still gets the AI's answer."""
    try:
        with SessionLocal() as db:
            db.add(call)
            db.commit()
    except SQLAlchemyError as problem:
        log.warning("The AI call was not written down: %s", type(problem).__name__)


class Call(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    at: datetime
    task: str
    model: str
    result: str
    seconds: float
    tokens_in: int
    tokens_out: int
    cost: float | None

    @field_validator("at")
    @classmethod
    def in_utc(cls, at: datetime) -> datetime:
        return at if at.tzinfo else at.replace(tzinfo=timezone.utc)  # SQLite forgets the zone


class Group(BaseModel):
    """All calls for one job with one model."""

    model_config = ConfigDict(from_attributes=True)

    task: str
    model: str
    calls: int
    errors: int
    seconds: float  # the average
    tokens: int
    cost: float | None


class AiLog(BaseModel):
    groups: list[Group]
    recent: list[Call]


@router.get("/ai-log", response_model=AiLog, dependencies=[Depends(require_role(Role.ANM))])
def ai_log(
    db: Annotated[Session, Depends(get_db)],
    days: Annotated[int, Query(ge=1, le=90)] = 7,
):
    lately = AiCall.at >= datetime.now(timezone.utc) - timedelta(days=days)
    groups = db.execute(
        select(
            AiCall.task,
            AiCall.model,
            func.count().label("calls"),
            func.sum(case((AiCall.result == "ok", 0), else_=1)).label("errors"),
            func.avg(AiCall.seconds).label("seconds"),
            func.sum(AiCall.tokens_in + AiCall.tokens_out).label("tokens"),
            func.sum(AiCall.cost).label("cost"),
        )
        .where(lately)
        .group_by(AiCall.task, AiCall.model)
        .order_by(AiCall.task, AiCall.model)
    ).all()
    recent = db.scalars(select(AiCall).where(lately).order_by(AiCall.id.desc()).limit(50)).all()
    return {"groups": groups, "recent": recent}
