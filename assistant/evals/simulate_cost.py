"""Offline cost SIMULATION of prompt caching and model routing. No API key, no model call, no real usage.

    npm run cost:simulate        (seeds the demo with the evals' frozen date, then runs this module)

ESTIMATES ONLY. This is not a measurement and not an eval:
- The demo has no Anthropic key, so the scripted mock model stands in for Claude. The tools, the fictitious demo
  data, the prompts and the router are the real ones; the answers are the mock's.
- Token counts are estimated at about 4 characters per token: counting real tokens needs the API. The API also adds
  its own tool-use instructions, which are not counted here. Compare "before" and "after", not absolute numbers.
- Output tokens are the mock's short answers: the real model also thinks, so real output is larger. Caching does not
  change output; routing makes each routed question's output 40x cheaper (Claude Haiku 5.5 vs Claude Opus 5.5).
- Costs use the list prices in assistant/pricing.py (checked on PRICES_CHECKED). They are not billing data.
- Latency and answer quality cannot be simulated: they need the real model (the evals in this folder).
- The mock's figures always verify, so no question escalates here.

How the cache is simulated (the rules in assistant/caching.py and the prompt-caching docs): requests run in order,
within the 5-minute TTL; the cache is per model; a request reads the longest prefix an earlier request wrote at a
breakpoint (the end of the fixed system block, or the end of an earlier request), and writes everything after it up
to its own last block; prefixes under 512 tokens are not cached. "Before" is the code before this change: every
request on the main model, no caching.
"""

from __future__ import annotations

import dataclasses
import hashlib
import json
import math
import os
import sys
from collections import defaultdict
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

import yaml

from assistant.agent import Assistant
from assistant.auth_token import Context
from assistant.config import Settings
from assistant.db import connect
from assistant.mock_model import MockAnthropic
from assistant.mock_reminders import MockReminderModel
from assistant.mock_report import MockReportAnthropic
from assistant.pricing import PRICES, PRICES_CHECKED
from assistant.reminders import ReminderAgent
from assistant.report import generate_report

from .expected import DEMO, TODAY, clinic_of, compute

CHARS_PER_TOKEN = 4
MIN_CACHEABLE = 512  # Claude Opus 5.5 and Claude Haiku 5.5
MAIN = "claude-opus-5-5"
BANNER = (
    "SIMULATION - ESTIMATES ONLY. Mock model, fictitious demo data, tokens estimated at ~4 characters per token, "
    f"list prices checked {PRICES_CHECKED}. Not real usage, cost or billing."
)


def tokens(text: str) -> int:
    return math.ceil(len(text) / CHARS_PER_TOKEN)


def _plain(value: Any) -> Any:
    if dataclasses.is_dataclass(value):
        return dataclasses.asdict(value)
    if isinstance(value, list):
        return [_plain(v) for v in value]
    if isinstance(value, dict):
        return {k: _plain(v) for k, v in value.items()}
    return value


def _dump(value: Any) -> str:
    return json.dumps(_plain(value), ensure_ascii=False, sort_keys=True)


@dataclasses.dataclass
class Call:
    """One recorded model request, split at the cache boundaries."""

    model: str
    fixed: str  # tools + output schema + fixed system block: everything before breakpoint 1
    parts: list[str]  # the context block, then each message, in order
    output: str


class Recorder:
    """Wraps a mock client: records every request as the API would see it, then lets the mock answer."""

    def __init__(self, inner: Any, run: str, calls: list[tuple[str, Call]]):
        self.inner, self.run, self.calls = inner, run, calls
        self.beta = self
        self.messages = self

    def create(self, **kw: Any) -> Any:
        system = kw["system"]
        blocks = [system] if isinstance(system, str) else [b["text"] for b in system]
        fixed = _dump(kw["tools"]) + _dump(kw["output_config"]) + blocks[0]
        parts = blocks[1:] + [_dump(m) for m in kw["messages"]]
        response = self.inner.beta.messages.create(**kw)
        self.calls.append((self.run, Call(kw["model"], fixed, parts, _dump(response.content))))
        return response


class CacheSim:
    """Per-model prefix cache, in request order (all within the 5-minute TTL)."""

    def __init__(self) -> None:
        self.entries: set[tuple[str, str]] = set()

    def request(self, call: Call) -> tuple[int, int, int]:
        """(uncached input, cache write, cache read) estimated tokens of one request."""
        prefixes: list[tuple[str, int]] = []  # (hash, tokens) at each block boundary, in order
        h, n = hashlib.sha256(), 0
        for i, piece in enumerate([call.fixed, *call.parts]):
            h.update(piece.encode())
            n += tokens(piece)
            prefixes.append((h.hexdigest(), n))
            if i == 0:
                fixed_end = len(prefixes) - 1
        total = prefixes[-1][1]
        read = max((t for key, t in prefixes if (call.model, key) in self.entries), default=0)
        if total < MIN_CACHEABLE:
            return total, 0, 0
        # Breakpoints: the end of the fixed block and the end of the request (automatic caching).
        for idx in (fixed_end, len(prefixes) - 1):
            key, t = prefixes[idx]
            if t >= MIN_CACHEABLE:
                self.entries.add((call.model, key))
        return 0, total - read, read


def _price(model: str, uncached: int, write: int, read: int, output: int) -> Decimal:
    p = PRICES[model]
    return uncached * p.input + write * p.cache_write + read * p.cache_read + output * p.output


def simulate(ro_url: str) -> dict:
    cases = yaml.safe_load((Path(__file__).parent / "cases.yaml").read_text())
    with connect(ro_url) as conn:
        expected = compute(conn)
    fill = {k: v for k, v in expected.items() if isinstance(v, str)}
    calls: list[tuple[str, Call]] = []
    routes: dict[str, str] = {}
    # Not the mock settings: the real router runs, and the recorder hands each request to the mock.
    settings = Settings(database_url=ro_url, token_secret="simulation-only", model=MAIN)

    for case in cases:
        locale = case.get("locale", "en")
        ctx = Context(
            clinic_id=clinic_of(case), today=TODAY, locale=locale, currency="BRL" if locale == "pt" else "USD"
        )
        if case.get("report"):
            run, route = f"report:{case['id']}", "monthly report"
            agent = Assistant(settings, client=Recorder(MockReportAnthropic(), run, calls))
            generate_report(agent, "2026-11", ctx)
        else:
            run = f"question:{case['id']}"
            agent = Assistant(settings, client=Recorder(MockAnthropic(), run, calls))
            route = agent.ask(case["question"].format(**fill), ctx).route
        routes[run] = route
    for locale in ("en", "pt"):
        ctx = Context(clinic_id=DEMO, today=TODAY, locale=locale, currency="BRL" if locale == "pt" else "USD")
        run = f"reminders:{locale}"
        ReminderAgent(settings, client=Recorder(MockReminderModel(), run, calls)).draft(ctx, "Demo Clinic")
        routes[run] = "collection agent"

    cache, cache_main_only = CacheSim(), CacheSim()
    rows: dict[str, dict[str, Decimal]] = defaultdict(lambda: defaultdict(Decimal))
    runs_per_route: dict[str, set[str]] = defaultdict(set)
    per_run: dict[str, dict] = {}
    for run, call in calls:
        route = routes[run]
        runs_per_route[route].add(run)
        total_in = tokens(call.fixed) + sum(tokens(p) for p in call.parts)
        out = tokens(call.output)
        uncached, write, read = cache.request(call)
        # The same request with caching but without routing (every request on the main model).
        on_main = dataclasses.replace(call, model=MAIN)
        main_only = cache_main_only.request(on_main)
        p = per_run.setdefault(run, {"route": route, "model_calls": 0, "cache_write": 0, "cache_read": 0})
        p["model_calls"] += 1
        p["cache_write"] += write
        p["cache_read"] += read
        r = rows[route]
        r["calls"] += 1
        r["input"] += total_in
        r["write"] += write
        r["read"] += read
        r["output"] += out
        r["before_input_usd_micro"] += total_in * PRICES[MAIN].input
        r["before_total_usd_micro"] += total_in * PRICES[MAIN].input + out * PRICES[MAIN].output
        r["cache_only_input_usd_micro"] += _price(MAIN, *main_only, 0)
        r["cache_only_total_usd_micro"] += _price(MAIN, *main_only, out)
        r["after_input_usd_micro"] += _price(call.model, uncached, write, read, 0)
        r["after_total_usd_micro"] += _price(call.model, uncached, write, read, out)

    report: dict = {
        "banner": BANNER,
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "prices_checked": PRICES_CHECKED,
        "routes": {},
        "runs": per_run,  # estimated tokens per eval case, e.g. to see that policy questions still read the cache
    }
    for route, r in rows.items():
        n = len(runs_per_route[route])
        report["routes"][route] = {
            "runs": n,
            "model_calls": int(r["calls"]),
            **{k: round(float(v) / n, 1) for k, v in r.items() if k != "calls"},
        }
    return report


def _table(report: dict) -> str:
    head = (
        "| Route | Runs | Model calls | Avg input tokens | Avg cache write | Avg cache read | "
        "Avg input cost before (USD) | With caching (USD) | With caching + routing (USD) | Input saving |\n"
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |\n"
    )
    lines = []
    for route, r in sorted(report["routes"].items()):
        before, after = r["before_input_usd_micro"] / 1e6, r["after_input_usd_micro"] / 1e6
        cached = r["cache_only_input_usd_micro"] / 1e6
        saving = f"{(1 - after / before) * 100:.0f}%" if before else "-"
        lines.append(
            f"| {route} | {r['runs']} | {r['model_calls']} | {r['input']:,.0f} | {r['write']:,.0f} | "
            f"{r['read']:,.0f} | {before:.5f} | {cached:.5f} | {after:.5f} | {saving} |"
        )
    return f"> {report['banner']}\n\n{head}" + "\n".join(lines) + "\n"


def main() -> int:
    ro_url = os.environ.get("DATABASE_URL_READONLY", "")
    if not ro_url:
        print("cost simulation needs DATABASE_URL_READONLY (the seeded demo database)", file=sys.stderr)
        return 1
    report = simulate(ro_url)
    out = Path(".eval-runs")
    out.mkdir(exist_ok=True)
    path = out / f"cost-simulation-{report['generated_at'].replace(':', '')}.json"
    path.write_text(json.dumps(report, indent=2) + "\n")
    print(_table(report))
    print(f"Full results (per route, micro-dollars): {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
