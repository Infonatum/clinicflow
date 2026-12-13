# Assistant cost: prompt caching and model routing

> **Estimates only, from fictitious demo data.** The public demo has no Anthropic API key, so every number below
> comes from an offline simulation: the scripted mock model stands in for Claude, token counts are estimated at about
> 4 characters per token, and costs come from list prices. None of it is real usage, a real bill or a measured
> latency. Read the numbers as a comparison of "before" and "after" on the same measure, not as absolute values.

## What changed

1. **Stable prompt prefix.** The fixed instructions are the first system block. The values that change per request
   (date, language, currency, report month, clinic name) moved to a short second block after it. The API caches by
   exact prefix in the order tools → system → messages, so a date inside the instructions used to change the prefix
   every day and per language.
2. **Two cache breakpoints** per request (`assistant/caching.py`): one at the end of the fixed block (tools plus
   instructions, the same for every clinic, day and language, with no clinic data in it), and automatic caching on
   the last block, so each round of a tool loop reads the earlier rounds from the cache. The minimum cacheable
   prefix is 512 tokens on Claude Opus 5.5 and Claude Haiku 5.5. The default 5-minute TTL is used.
3. **Usage columns.** `assistant_requests` and `ai_reports` store `cache_creation_input_tokens`,
   `cache_read_input_tokens` and `estimated_cost_micro_usd`. `assistant_requests` also stores `model` and `route`.
   `input_tokens` is the uncached input only, as the API reports it.
4. **Router** (`assistant/router.py`). Rules, with no model call, send single-lookup questions to Claude Haiku 5.5.
   Comparisons, rankings across periods, per-period breakdowns, "why" questions, change requests, long or
   multi-period questions and anything unclear go to Claude Opus 5.5. A simple-route answer that fails figure
   verification, or is refused, is answered again by the main model. Both runs share the same per-question output
   and tool-call caps. `ASSISTANT_ROUTING=off` sends everything to the main model. The monthly report and the
   collection agent always use the main model.
5. **Cost estimate** (`assistant/pricing.py`). One dated price table, checked on 2026-12-13 against
   [Anthropic's pricing page](https://platform.claude.com/docs/en/about-claude/pricing). An unknown model gets no
   estimate rather than a guess. There is no public API for prices. The Admin API's cost report gives real spend,
   but only aggregated, with an admin key.
6. **Same caching** in the monthly report (`assistant/report.py`) and the collection agent
   (`assistant/reminders.py`).

## Simulated before and after

`npm run cost:simulate` (`scripts/simulate-cost.sh`, `assistant/evals/simulate_cost.py`) reseeds the demo with the
evals' frozen date, so run it on a local or CI database, never against production. It then runs the 22 eval questions (5 of them policy questions that call `search_clinic_docs`), 5 monthly reports and 2 collection-agent runs (English and
Portuguese) through the real loops, tools, router and prompts, with the mock model in place of Claude. It records
each request as the API would receive it. Run on 2026-12-13, after the policy-document tool was added:

> SIMULATION - ESTIMATES ONLY. Mock model, fictitious demo data, tokens estimated at ~4 characters per token, list
> prices checked 2026-12-13. Not real usage, cost or billing.

| Route            | Runs | Model calls | Avg input tokens | Avg cache write | Avg cache read | Input cost before (USD) | With caching (USD) | Caching + routing (USD) | Input saving |
| ---------------- | ---: | ----------: | ---------------: | --------------: | -------------: | ----------------------: | -----------------: | ----------------------: | -----------: |
| simple           |   16 |          32 |            4,358 |             769 |          3,589 |                 0.01743 |            0.00456 |                 0.00013 |          99% |
| complex          |    6 |          11 |            3,964 |             876 |          3,088 |                 0.01586 |            0.00353 |                 0.00500 |          68% |
| monthly report   |    5 |          10 |            5,372 |           1,182 |          4,190 |                 0.02149 |            0.00675 |                 0.00675 |          69% |
| collection agent |    2 |           4 |            1,888 |             853 |          1,035 |                 0.00755 |            0.00447 |                 0.00447 |          41% |

Costs are averages per run (question, report or reminder batch) and cover input only. "Before" is the previous code:
every request on Claude Opus 5.5, with no caching. Cache write and read are averages under caching + routing. The
full results, output included, are written to the gitignored `.eval-runs/`, with a per-case breakdown under `runs`.

The `search_clinic_docs` definition, the `sources` field of the answer schema and the policy rules all sit in the
fixed, cached prefix. Together they add about 500 estimated tokens to every request (about 1,000 per two-call
question, which is why the input averages grew), and that text is read from the cache like the rest of the prefix. Each of the five policy cases reads about 3,700 estimated tokens from the cache over its two
model calls, the same as the finance questions. Retrieved passages are a tool result, so they are cached for the
answer round like any other tool output.

### What the simulation shows

- **Caching alone** cuts estimated input cost by about two thirds on every route. In a tool loop, most of each
  request is the previous round, so it is read at 0.05x the input price on Claude Opus 5.5.
- **Routing** makes the simple route about 40x cheaper again: Claude Haiku 5.5 costs $0.10 per million input
  tokens against $4.
- **Routing splits the cache.** The cache is per model. With routing on, the few complex questions find the Opus
  prefix cold more often, because the simple questions no longer keep it warm. So the complex route costs more with
  routing (0.00513) than with caching alone (0.00301). Overall it is still far cheaper, because most questions are
  simple lookups.
- The collection agent's fixed prefix is small (2 tools), so it gains the least.

### What the simulation cannot show

- **Real token counts.** Counting needs the API, and the API also adds its own tool-use instructions.
- **Output.** The mock does not think and writes short answers, so output tokens are under-estimated. Caching does
  not change output cost. Routing makes the output of each routed question 40x cheaper.
- **Latency and answer quality.** These need the real model. The mock's figures always verify, so the simulation
  also never escalates.

## Pending: evals with the real model

The acceptance criterion "evals pass 100% with routing on" needs a real `ANTHROPIC_API_KEY`, which the demo does not
have. The evals and the `eval-reviewer` subagent never run against the mock. Until a key is available, quality on
the simple route rests on four things:

- the router's unit tests (`assistant/tests/test_router.py`)
- figure verification, unchanged
- escalation to the main model
- `ASSISTANT_ROUTING=off` as a switch

Known limits of the safety net: escalation catches answers whose figures fail verification and refusals, not a
wrong answer that passes them. An answer with no figures (a list of patients) passes, and so does a figure that is
the sum or difference of two returned values from the wrong period. An escalated run starts its tool loop again
inside the remaining budget, so if the small model used every tool call, the main model's answer comes back
unverified and marked low confidence (it fails safe). In the evals, 14 of the 17 questions go to the small model.

With a key, run `npm run evals` with routing on and off. The log prints each case's route. Compare the stored `route`, cache and cost columns per
route, and add real latency.

## Notes

- Demo sandboxes copy their template's monthly reports, usage columns included. A future spend report should skip
  clinics with `demo_expires_at`.
- Update `pricing.py` and its date when prices change or a model is added.
