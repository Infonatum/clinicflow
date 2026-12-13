"""The price table and the cost estimate per request."""

from datetime import date
from decimal import Decimal

from assistant.pricing import PRICES, PRICES_CHECKED, estimate_micro_usd, price_of


def test_price_table_is_dated_and_consistent():
    assert date.fromisoformat(PRICES_CHECKED) <= date.today()
    for model, p in PRICES.items():
        # 5-minute cache writes cost 1.25x the input price on every model.
        assert p.cache_write == p.input * Decimal("1.25"), model
        assert p.cache_read < p.input < p.output, model


def test_estimate_in_micro_dollars():
    # Opus 5.5: 1,000 input x $4/MTok + 500 output x $20 + 1,500 written x $5 + 3,000 read x $0.20
    # = 4,000 + 10,000 + 7,500 + 600 micro-dollars.
    assert estimate_micro_usd({"claude-opus-5-5": [1000, 500, 1500, 3000]}) == 22_100
    # The same question on Haiku 5.5 is 40x cheaper: 100 + 250 + 187.5 + 30 = 567.5 -> 568 (half up).
    assert estimate_micro_usd({"claude-haiku-5-5": [1000, 500, 1500, 3000]}) == 568
    # An escalated question adds both models.
    both = {"claude-haiku-5-5": [1000, 500, 1500, 3000], "claude-opus-5-5": [1000, 500, 1500, 3000]}
    assert estimate_micro_usd(both) == 22_668


def test_unknown_models_are_not_guessed_and_the_mock_is_free():
    assert estimate_micro_usd({"claude-unknown-9": [1, 1, 0, 0]}) is None
    assert estimate_micro_usd({"mock": [500, 500, 0, 0]}) == 0
    assert estimate_micro_usd({}) == 0
    assert price_of("claude-opus-5-5-20261101") == PRICES["claude-opus-5-5"]
    assert price_of("claude-opus-5-5-preview") is None
