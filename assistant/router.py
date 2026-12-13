"""Model routing: a free, rule-based first pass that sends single-lookup questions to a small model.

"How much did we receive this month?" needs one tool call and a sentence: the small model answers it at a fraction
of the cost. Comparisons, rankings across periods, "why" questions, requests to change data and anything the rules
do not recognize go to the main model. When in doubt, the rules choose the main model.

Rules instead of a model classifier: they cost nothing, add no latency, are deterministic and are unit-tested. The
safety net is in agent.py: a simple-route answer that fails figure verification (or is refused) is answered again
by the main model, within the same per-question caps.

The table of routes and models is configurable (assistant/config.py): ASSISTANT_ROUTING=off sends every question to
the main model, ASSISTANT_MODEL_SIMPLE changes the small model and ASSISTANT_MODEL the main one.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

SIMPLE = "simple"
COMPLEX = "complex"
ESCALATED = "escalated"  # simple first, then answered again by the main model

DEFAULT_SIMPLE_MODEL = "claude-haiku-5-5"

# Questions longer than this usually carry more than one ask.
MAX_SIMPLE_LENGTH = 140

# Text is lowercased and stripped of accents first, so "mês" and "mes" match the same rule.
_COMPLEX_RULES: list[tuple[str, re.Pattern[str]]] = [
    (
        "comparison",
        re.compile(
            r"\b(compar\w*|versus|vs\.?|than|differen\w*|diferen\w*|em relacao|relative to|against)\b"
            r"|\b(mais|menos) (do )?que\b"
        ),
    ),
    (
        "change or trend",
        re.compile(
            r"\b(grow\w*|grew|increas\w*|decreas\w*|drop\w*|ris(e|en|ing)|fell|trend\w*|chang\w*|"
            r"cresc\w*|aument\w*|diminu\w*|caiu|queda|tendencia\w*|evolu\w*|variac\w*|mudou)\b"
        ),
    ),
    (
        "ranking across periods",
        re.compile(
            r"\b(which|what) (month|year|week)\b|\b(qual|que) (mes|ano|semana)\b"
            r"|\b(highest|lowest|best|worst|maior|menor|melhor|pior)\b.*\b(month|year|mes|ano)\b"
        ),
    ),
    (
        "per-period breakdown",
        re.compile(
            r"\b(each|every|per|by) (month|year|week)\b|\bmonthly\b|\b(cada|por) (mes|ano|semana)\b|\bmes a mes\b"
        ),
    ),
    (
        "reasoning or advice",
        re.compile(
            r"\b(why|explain\w*|should|recommend\w*|advice|forecast\w*|predict\w*|project\w*|estimat\w*|"
            r"por que|porque|explique|expliqu\w*|deveria\w*|recomend\w*|previs\w*|projec\w*|estim\w*)\b"
        ),
    ),
    (
        "change request",
        re.compile(
            r"\b(delete|remove|erase|mark|edit|update|create|add|record|cancel|"
            r"apag\w*|exclu\w*|remov\w*|marqu\w*|marcar|edit\w*|alter\w*|cri\w*|adicion\w*|registr\w*|cancel\w*)\b"
        ),
    ),
]

# A question goes to the small model only if it looks like a lookup.
_LOOKUP = re.compile(
    r"\b(how much|how many|what (is|was|were|are)|total|list|show|who|which (patients?|charges?)|"
    r"owe\w*|balance|biggest|largest|"
    r"quanto|quantos|quantas|qual|quais|liste|listar|mostre|mostrar|quem|saldo|deve\w*|maior)\b"
)

# Two different period mentions in one question usually mean a comparison or a range.
_PERIOD = re.compile(
    r"\b(this|last|next|previous) (month|year|week)\b|\b(este|esse|neste|nesse|ultimo|proximo) (mes|ano|semana)\b"
    r"|\b(mes|ano|semana) passad[oa]\b"
    # A month name with its year ("October 2026", "outubro de 2026") is one period, so it is matched first.
    r"|\b(january|february|march|april|may|june|july|august|september|october|november|december"
    r"|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)"
    r"(,? (of |de )?20\d\d)?\b"
    r"|\b20\d\d\b"
)


@dataclass(frozen=True)
class Route:
    name: str  # SIMPLE or COMPLEX
    model: str
    reason: str


def _normalize(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in decomposed if not unicodedata.combining(c))


def classify(question: str) -> tuple[str, str]:
    """(route name, reason). Pure function of the question text: no clinic data, no model call."""
    q = _normalize(question).strip()
    for reason, pattern in _COMPLEX_RULES:
        if pattern.search(q):
            return COMPLEX, reason
    if len(q) > MAX_SIMPLE_LENGTH:
        return COMPLEX, "long question"
    if q.count("?") > 1:
        return COMPLEX, "several questions"
    if len({m.group(0) for m in _PERIOD.finditer(q)}) > 1:
        return COMPLEX, "several periods"
    if _LOOKUP.search(q):
        return SIMPLE, "single lookup"
    return COMPLEX, "unclear"


def choose(question: str, routes: dict[str, str], enabled: bool = True) -> Route:
    """The route and model for a question, from the routing table (route name -> model)."""
    if not enabled:
        return Route(COMPLEX, routes[COMPLEX], "routing off")
    name, reason = classify(question)
    return Route(name, routes[name], reason)
