"""Prompt caching and usage accounting shared by every model loop (assistant, monthly report, collection agent).

Prompt caching. The API stores the processed prompt up to a cache_control breakpoint and reuses it when a later
request starts with the very same bytes, in the order tools -> system -> messages. Each loop uses two breakpoints
(of the 4 allowed):
1. The end of the fixed system block: tools + fixed instructions, the same for every clinic, day and language.
   Values that change per request (date, language, currency, month, clinic name) go in a second system block
   after it, or they would invalidate the cache.
2. Automatic (top-level cache_control on the request): the last block of each request, so every round of a tool
   loop reads the rounds before it from the cache instead of paying for them again.
A prefix shorter than the model's minimum (512 tokens on Claude Opus 5.5 and Claude Haiku 5.5) is silently not
cached. The default 5-minute TTL fits: rounds of one run are seconds apart, and each read renews it.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .pricing import estimate_micro_usd

CACHE = {"type": "ephemeral"}


def system_blocks(stable: str, context: str) -> list[dict[str, Any]]:
    """The system prompt as two text blocks: the fixed instructions (cached) first, then the per-request context."""
    return [{"type": "text", "text": stable, "cache_control": CACHE}, {"type": "text", "text": context}]


def usage_of(response: Any) -> tuple[int, int, int, int]:
    """(input, output, cache write, cache read) tokens of one response. input_tokens excludes the cached parts."""
    u = response.usage
    return (
        u.input_tokens,
        u.output_tokens,
        getattr(u, "cache_creation_input_tokens", None) or 0,
        getattr(u, "cache_read_input_tokens", None) or 0,
    )


@dataclass
class Usage:
    """Token usage of a run, summed over its model calls, and its estimated cost."""

    input_tokens: int = 0  # uncached input only, as the API reports it
    output_tokens: int = 0
    cache_creation_input_tokens: int = 0
    cache_read_input_tokens: int = 0
    model: str = ""
    # model -> [input, output, cache write, cache read] tokens: an escalated question bills two models.
    usage_by_model: dict[str, list[int]] = field(default_factory=dict)

    def add_usage(self, response: Any) -> None:
        i, o, w, r = usage_of(response)
        self.input_tokens += i
        self.output_tokens += o
        self.cache_creation_input_tokens += w
        self.cache_read_input_tokens += r
        totals = self.usage_by_model.setdefault(str(getattr(response, "model", self.model)), [0, 0, 0, 0])
        for k, n in enumerate((i, o, w, r)):
            totals[k] += n

    def usage(self) -> dict[str, int]:
        """The `usage` object returned to the app (validated by src/lib/ai-usage.ts)."""
        estimate = estimate_micro_usd(self.usage_by_model)
        return {
            "input_tokens": self.input_tokens,
            "output_tokens": self.output_tokens,
            "cache_creation_input_tokens": self.cache_creation_input_tokens,
            "cache_read_input_tokens": self.cache_read_input_tokens,
            # Left out when a model's price is unknown (assistant/pricing.py never guesses).
            **({} if estimate is None else {"estimated_cost_micro_usd": estimate}),
        }
