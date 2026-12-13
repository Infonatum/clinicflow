"""Estimated cost of a model run, from the one price table in the project.

Prices are Anthropic first-party API list prices in USD per million tokens. They were checked on PRICES_CHECKED
against https://platform.claude.com/docs/en/about-claude/pricing: check again, and update the date, before relying on
the estimates or when a model is added. The estimate is for comparing routes and runs, not for billing.

A price in USD per million tokens is the same number as micro-dollars (1/1,000,000 USD) per token, so the cost
of N tokens in micro-dollars is N x price. The estimate is stored as integer micro-dollars, like all money here.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

PRICES_CHECKED = "2026-12-13"


@dataclass(frozen=True)
class Price:
    """USD per million tokens (= micro-dollars per token)."""

    input: Decimal
    output: Decimal
    cache_write: Decimal  # 5-minute TTL, the only one this app uses (1.25x input)
    cache_read: Decimal


def _p(input: str, output: str, cache_write: str, cache_read: str) -> Price:
    return Price(Decimal(input), Decimal(output), Decimal(cache_write), Decimal(cache_read))


# Claude Haiku 5.5 costs 5x more for prompts over 100,000 tokens. The assistant's prompts are a few thousand tokens
# (output and tool-call caps keep them far below that), so only the standard tier is listed.
PRICES: dict[str, Price] = {
    "claude-opus-5-5": _p("4", "20", "5", "0.20"),
    "claude-haiku-5-5": _p("0.10", "0.50", "0.125", "0.01"),
    "claude-sonnet-5-5": _p("2", "10", "2.50", "0.10"),
    # Possible server-side fallback models (a refused request re-runs on one of these inside the same call).
    "claude-opus-5": _p("5", "25", "6.25", "0.50"),
    "claude-opus-4-8": _p("5", "25", "6.25", "0.50"),
}

# The scripted mock models (mock_model.MOCK_MODEL) make no API call.
FREE_MODELS = {"mock"}


def price_of(model: str) -> Price | None:
    if model in PRICES:
        return PRICES[model]
    # A dated snapshot id ("claude-opus-5-5-20261101") is priced as its model.
    for name, price in PRICES.items():
        if model.startswith(name + "-") and model[len(name) + 1 :].isdigit():
            return price
    return None


def estimate_micro_usd(usage_by_model: dict[str, list[int]]) -> int | None:
    """Estimated cost in integer micro-dollars of usage per model ([input, output, cache write, cache read]).

    None when a model is not in the table: an unknown price is reported as unknown, never guessed."""
    total = Decimal(0)
    for model, (inp, out, write, read) in usage_by_model.items():
        if model in FREE_MODELS:
            continue
        price = price_of(model)
        if price is None:
            return None
        total += inp * price.input + out * price.output + write * price.cache_write + read * price.cache_read
    return int(total.quantize(Decimal(1), rounding=ROUND_HALF_UP))
