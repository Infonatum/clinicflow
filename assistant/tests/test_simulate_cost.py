"""The offline cost simulation's cache model (assistant/evals/simulate_cost.py)."""

from assistant.evals.simulate_cost import CacheSim, Call, tokens

FIXED = "f" * 4000  # 1,000 estimated tokens: above the 512-token minimum
CONTEXT = "c" * 40


def test_second_request_reads_the_first_one_from_the_cache():
    sim = CacheSim()
    first = Call("claude-opus-5-5", FIXED, [CONTEXT, "question"], "")
    second = Call("claude-opus-5-5", FIXED, [CONTEXT, "question", "tool round"], "")
    assert sim.request(first) == (0, tokens(FIXED) + tokens(CONTEXT) + tokens("question"), 0)
    uncached, write, read = sim.request(second)
    assert read == tokens(FIXED) + tokens(CONTEXT) + tokens("question") and write == tokens("tool round")


def test_another_day_reuses_only_the_fixed_block():
    sim = CacheSim()
    sim.request(Call("claude-opus-5-5", FIXED, ["Today is 2026-12-10", "q"], ""))
    _, _, read = sim.request(Call("claude-opus-5-5", FIXED, ["Today is 2026-12-11", "q"], ""))
    assert read == tokens(FIXED)


def test_cache_is_per_model_and_short_prompts_are_not_cached():
    sim = CacheSim()
    sim.request(Call("claude-opus-5-5", FIXED, ["q"], ""))
    assert sim.request(Call("claude-haiku-5-5", FIXED, ["q"], ""))[2] == 0
    short = Call("claude-opus-5-5", "short", ["q"], "")
    assert sim.request(short) == (tokens("short") + tokens("q"), 0, 0)
    assert sim.request(short) == (tokens("short") + tokens("q"), 0, 0)
