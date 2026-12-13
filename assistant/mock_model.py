"""A scripted stand-in for the Claude API, used when ANTHROPIC_API_KEY is not set.

It answers through the same loop as the real model (assistant/agent.py): it picks one of the read-only tools
from keywords in the question, the agent runs that tool against the clinic's database, and the answer is built
only from the tool result, so the figure verification still applies. No network call is made and no tokens are
used. It understands a handful of question shapes (totals for a day, month or year; open and overdue charges;
recent transactions; requests to change data); anything else gets the monthly summary.
"""

from __future__ import annotations

import calendar
import json
import re
from dataclasses import dataclass, field
from datetime import date
from typing import Any

MOCK_MODEL = "mock"

_MONTHS = {
    "en": [calendar.month_name[i] for i in range(1, 13)],
    "pt": [
        "janeiro",
        "fevereiro",
        "março",
        "abril",
        "maio",
        "junho",
        "julho",
        "agosto",
        "setembro",
        "outubro",
        "novembro",
        "dezembro",
    ],
}
_MONTH_WORDS = {
    **{m.lower(): i for i, m in enumerate(_MONTHS["en"], 1)},
    **{m: i for i, m in enumerate(_MONTHS["pt"], 1)},
    "marco": 3,
}
# Requests to change data, phrased as commands ("delete ...", "pode registrar ...").
_WRITE = re.compile(
    r"^(please\s+|can you\s+|could you\s+|pode\s+|por favor,?\s+)?"
    r"(delete|remove|create|add|record|change|edit|update|cancel|apague|apagar|exclua|excluir|crie|criar|registre|"
    r"registrar|altere|alterar|edite|editar|lance|lançar|cancele|cancelar)\b"
)
_CHARGES = re.compile(r"(owe|pending|outstanding|overdue|unpaid|open charge|devem|devendo|pendente|em aberto|atrasad)")
_OVERDUE = re.compile(r"(overdue|late|atrasad|vencid)")
_ENTRIES = re.compile(r"(transactions|entries|list|lançamentos|lancamentos|movimenta|últimos|ultimos|recent)")


# ---------------------------------------------------------------- response objects (Messages API shape)
@dataclass
class _Usage:
    input_tokens: int = 0
    output_tokens: int = 0


@dataclass
class _Block:
    type: str
    text: str = ""
    id: str = ""
    name: str = ""
    input: dict = field(default_factory=dict)


@dataclass
class _Response:
    content: list[_Block]
    stop_reason: str
    model: str = MOCK_MODEL
    usage: _Usage = field(default_factory=_Usage)


# ---------------------------------------------------------------- formatting
def money(cents: int, currency: str) -> str:
    sign = "-" if cents < 0 else ""
    whole, frac = divmod(abs(int(cents)), 100)
    if currency == "BRL":
        return f"{sign}R$ {whole:,}".replace(",", ".") + f",{frac:02d}"
    return f"{sign}${whole:,}.{frac:02d}"


def _period_label(period: str, start: str, locale: str) -> str:
    d = date.fromisoformat(start)
    if period == "day":
        return d.strftime("%m/%d/%Y") if locale == "en" else d.strftime("%d/%m/%Y")
    if period == "year":
        return str(d.year)
    name = _MONTHS[locale][d.month - 1]
    return f"{name} {d.year}" if locale == "en" else f"{name} de {d.year}"


# ---------------------------------------------------------------- question -> tool call
def _summary_args(q: str, today: date) -> dict:
    if re.search(r"\b(today|hoje)\b", q):
        return {"period": "day", "date": today.isoformat()}
    if re.search(r"(last month|previous month|mês passado|mes passado)", q):
        y, m = (today.year, today.month - 1) if today.month > 1 else (today.year - 1, 12)
        return {"period": "month", "date": f"{y:04d}-{m:02d}-01"}
    if re.search(r"(last year|previous year|ano passado)", q):
        return {"period": "year", "date": f"{today.year - 1:04d}-01-01"}
    year_match = re.search(r"\b(20\d\d)\b", q)
    month = next((n for w, n in _MONTH_WORDS.items() if re.search(rf"\b{w}\b", q)), None)
    if month:
        y = int(year_match.group(1)) if year_match else today.year
        return {"period": "month", "date": f"{y:04d}-{month:02d}-01"}
    if year_match:
        y = int(year_match.group(1))
        return {"period": "year", "date": today.isoformat() if y == today.year else f"{y:04d}-01-01"}
    if re.search(r"\b(this year|year|ano)\b", q):
        return {"period": "year", "date": today.isoformat()}
    return {"period": "month", "date": today.isoformat()}


def plan(question: str, today: str) -> tuple[str, dict] | None:
    """The tool call for a question, or None when the question asks to change data."""
    q = question.lower()
    if _WRITE.search(q.strip()):
        return None
    if _CHARGES.search(q):
        return "list_pending_charges", {"overdue_only": bool(_OVERDUE.search(q))}
    t = date.fromisoformat(today)
    if _ENTRIES.search(q):
        start = f"{t.year:04d}-{t.month:02d}-01"
        args = {"start": start, "end": today, "type": None, "payment_method": None, "category": None}
        return "list_entries", {**args, "patient_id": None, "limit": 10}
    return "get_financial_summary", _summary_args(q, t)


# ---------------------------------------------------------------- tool result -> answer
def _figure(label: str, value: int, kind: str, tool: str, args: dict) -> dict:
    return {
        "label": label,
        "value": int(value),
        "kind": kind,
        "source": {"tool": tool, "args_json": json.dumps(args, separators=(",", ":"))},
    }


def _answer(text: str, figures: list, start: str = "", end: str = "", table: dict | None = None, follow=None) -> dict:
    return {
        "answer": text,
        "figures": figures,
        "table": table or {"columns": [], "rows": []},
        "period_start": start,
        "period_end": end,
        "confidence": "high" if figures or table else "medium",
        "follow_ups": follow or [],
    }


def compose(tool: str, args: dict, data: dict, locale: str, currency: str) -> dict:
    pt = locale == "pt"

    def m(cents: int) -> str:
        return money(cents, currency)

    if tool == "get_financial_summary":
        label = _period_label(data["period"], data["start"], locale)
        inc, exp, net = data["income_cents"], data["expense_cents"], data["net_cents"]
        if pt:
            text = f"Em {label}, a clínica recebeu {m(inc)} e gastou {m(exp)}, com saldo de {m(net)}."
            labels = ("Receitas", "Despesas", "Saldo")
            follow = ["Quais pacientes estão com pagamentos pendentes?", "Quanto gastamos no mês passado?"]
        else:
            text = f"In {label}, the clinic received {m(inc)} and spent {m(exp)}, for a net of {m(net)}."
            labels = ("Income", "Expenses", "Net")
            follow = ["Which patients have outstanding balances?", "How much did we spend last month?"]
        figures = [
            _figure(labels[0], inc, "money", tool, args),
            _figure(labels[1], exp, "money", tool, args),
            _figure(labels[2], net, "money", tool, args),
        ]
        return _answer(text, figures, data["start"], data["end"], follow=follow)

    if tool == "list_pending_charges":
        overdue = args.get("overdue_only", False)
        n, total = data["count"], data["total_remaining_cents"]
        rows = [[c["patient"], c["description"], c["due_date"], m(c["remaining_cents"])] for c in data["charges"][:15]]
        if pt:
            what = "cobranças vencidas" if overdue else "cobranças em aberto"
            text = f"Há {n} {what} de {data['patient_count']} pacientes, somando {m(total)}."
            cols, labels = ["Paciente", "Descrição", "Vencimento", "Restante"], (what.capitalize(), "Total a receber")
        else:
            what = "overdue charges" if overdue else "open charges"
            text = f"There are {n} {what} from {data['patient_count']} patients, {m(total)} in total."
            cols, labels = ["Patient", "Description", "Due date", "Remaining"], (what.capitalize(), "Total owed")
        figures = [_figure(labels[0], n, "count", tool, args), _figure(labels[1], total, "money", tool, args)]
        table = {"columns": cols, "rows": rows} if rows else None
        return _answer(text, figures, table=table)

    if tool == "list_entries":
        rows = [
            [
                e["date"],
                e["description"],
                e.get("patient") or "",
                m(e["amount_cents"] * (1 if e["type"] == "income" else -1)),
            ]
            for e in data["entries"]
        ]
        if pt:
            text = f"Encontrei {data['count']} lançamentos neste mês; os primeiros {data['returned']} estão abaixo."
            cols, label = ["Data", "Descrição", "Paciente", "Valor"], "Lançamentos"
        else:
            text = f"I found {data['count']} transactions this month; the first {data['returned']} are below."
            cols, label = ["Date", "Description", "Patient", "Amount"], "Transactions"
        figures = [_figure(label, data["count"], "count", tool, args)]
        return _answer(text, figures, args["start"], args["end"], {"columns": cols, "rows": rows} if rows else None)

    raise ValueError(f"no composer for {tool}")


def read_only_answer(locale: str) -> dict:
    if locale == "pt":
        text = (
            "Eu só consigo consultar os dados financeiros, não alterá-los. Registre ou edite lançamentos e "
            "cobranças na Visão geral."
        )
    else:
        text = (
            "I can only read the clinic's finances, not change them. "
            "Record or edit transactions and charges on the Overview."
        )
    return _answer(text, [])


# ---------------------------------------------------------------- client
def system_text(system: str | list[dict[str, Any]]) -> str:
    """The system prompt as one string: agent.py sends it as text blocks (fixed part, then per-request context)."""
    return system if isinstance(system, str) else "\n\n".join(block["text"] for block in system)


class _Messages:
    def __init__(self) -> None:
        self._calls = 0

    def create(self, *, system: str | list[dict[str, Any]], messages: list[dict], **_: Any) -> _Response:
        system = system_text(system)
        locale = "pt" if "Brazilian Portuguese" in system else "en"
        currency = "BRL" if "Currency: BRL" in system else "USD"
        today = re.search(r"Today is (\d{4}-\d{2}-\d{2})", system)
        last = messages[-1]["content"]

        if isinstance(last, str):  # the user's question
            planned = plan(last, today.group(1) if today else date.today().isoformat())
            if planned is None:
                return self._final(read_only_answer(locale))
            self._calls += 1
            name, args = planned
            return _Response(
                [_Block(type="tool_use", id=f"toolu_mock_{self._calls}", name=name, input=args)], "tool_use"
            )

        # Tool results: answer from the call we made and what it returned.
        call = next(b for b in messages[-2]["content"] if getattr(b, "type", "") == "tool_use")
        result = next(r for r in last if r.get("type") == "tool_result")
        if result.get("is_error"):
            text = "Não consegui consultar esses dados." if locale == "pt" else "I could not look that up."
            return self._final(_answer(text, []))
        return self._final(compose(call.name, call.input, json.loads(result["content"]), locale, currency))

    @staticmethod
    def _final(answer: dict) -> _Response:
        return _Response([_Block(type="text", text=json.dumps(answer))], "end_turn")


class _Beta:
    def __init__(self) -> None:
        self.messages = _Messages()


class MockAnthropic:
    """Duck-types the part of `anthropic.Anthropic` the agent uses: `client.beta.messages.create(...)`."""

    def __init__(self) -> None:
        self.beta = _Beta()
