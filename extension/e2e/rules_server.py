"""Answers e2e/real-record.mjs with the real rules: one line of JSON in, one answer out."""

import json
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[2] / "backend"))
from app.agents import AGENTS  # noqa: E402
from app.models import Role  # noqa: E402
from app.orders import Work  # noqa: E402
from app.playbook import Answers, Card, Screen, next_step  # noqa: E402
from app.tools import Context, dispatch  # noqa: E402


def follow(order: dict) -> str:
    """The real checks of an order. Only the AI's choice of a tool is made up by the test."""
    context = Context(Role.ANM, [], order["text"], order["text"], order["session_date"])
    context.work = Work(**order["work"])
    context.session_date = date.fromisoformat(order["session_date"])
    arguments = json.dumps(order["arguments"])
    return dispatch(context, AGENTS["helper"][1], order["tool"], arguments).model_dump_json()


for line in sys.stdin:
    question = json.loads(line)
    if isinstance(question, dict):
        print(follow(question), flush=True)
        continue
    card, answers, screen = question
    step = next_step(Card(**card), Answers(**answers), Screen(**screen), live_allowed=True)
    print(step.model_dump_json(), flush=True)
