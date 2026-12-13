"""Scripted stand-in for Claude when writing a monthly report without ANTHROPIC_API_KEY.

Like assistant/mock_model.py it speaks the Messages API shape: the first turn asks for the three tool calls the
report prompt lists, the agent runs them against the clinic's database, and the second turn writes the report
only from those results, so the figure verification still applies. No network call, no tokens.
"""

from __future__ import annotations

import json
import re
from datetime import date
from typing import Any

from .mock_model import _Block, _period_label, _Response, money, system_text

_START = re.compile(r"for the report month \(date (\d{4}-\d{2}-\d{2})\)")
_PREVIOUS = re.compile(r"for the previous month \(date (\d{4}-\d{2}-\d{2})\)")
_END = re.compile(r"`period_end` = (\d{4}-\d{2}-\d{2})")


_METHODS = {
    "en": {
        "card": "card",
        "cash": "cash",
        "check": "check",
        "ach": "ACH",
        "zelle_venmo": "Zelle / Venmo",
        "hsa_fsa": "HSA / FSA",
        "pix": "Pix",
    },
    "pt": {
        "card": "cartão",
        "cash": "dinheiro",
        "check": "cheque",
        "ach": "transferência",
        "zelle_venmo": "Zelle / Venmo",
        "hsa_fsa": "HSA / FSA",
        "pix": "Pix",
    },
}

# Stored category names are English keys; the app shows them translated (messages/pt.json "categories").
_PT_CATEGORIES = {
    "Rent": "Aluguel",
    "Supplies": "Material e insumos",
    "Utilities": "Água, luz e internet",
    "Salaries": "Salários",
    "Taxes": "Impostos",
    "Refund": "Devolução",
    "Other expense": "Outras saídas",
    "Uncategorized": "Sem categoria",
}


def _figure(label: str, value: int, kind: str, tool: str, args: dict) -> dict:
    return {
        "label": label,
        "value": int(value),
        "kind": kind,
        "source": {"tool": tool, "args_json": json.dumps(args, separators=(",", ":"))},
    }


def _pct(now: int, before: int) -> str:
    return f"{abs(now - before) * 100 / before:.0f}%" if before else ""


def compose_report(
    month: dict, month_args: dict, prev: dict, prev_args: dict, overdue: dict, end: str, locale: str, currency: str
) -> dict:
    pt = locale == "pt"

    def m(cents: int) -> str:
        return money(cents, currency)

    label = _period_label("month", month["start"], locale)
    prev_label = _period_label("month", prev["start"], locale)
    inc, exp, net = month["income_cents"], month["expense_cents"], month["net_cents"]
    p_inc = prev["income_cents"]
    change = inc - p_inc
    n_over, owed = overdue["count"], overdue["total_remaining_cents"]
    partial = end < month["end"]
    pct = _pct(inc, p_inc)
    expenses = [c for c in month["categories"] if c["type"] == "expense"]
    top_exp = max(expenses, key=lambda c: c["total"]) if expenses else None
    methods = sorted(month["income_by_method"].items(), key=lambda kv: -kv[1])
    top_method = methods[0] if methods and methods[0][1] > 0 else None
    over_args = {"overdue_only": True}

    if pt:
        through = f" (até {date.fromisoformat(end).strftime('%d/%m')})" if partial else ""
        trend = "acima" if change >= 0 else "abaixo"
        summary = (
            f"Em {label}{through}, a clínica recebeu {m(inc)} e gastou {m(exp)}, com saldo de {m(net)}. "
            f"As receitas ficaram {m(abs(change))}{f' ({pct})' if pct else ''} {trend} de {prev_label}"
            f"{', que já está fechado' if partial else ''}. "
            f"Há {n_over} cobranças vencidas, somando {m(owed)} a receber."
        )
        highlights = []
        if top_exp:
            cat = _PT_CATEGORIES.get(top_exp["category"], top_exp["category"])
            highlights.append(f"Maior despesa: {cat} ({m(top_exp['total'])}).")
        if top_method:
            highlights.append(f"Principal forma de pagamento: {_METHODS[locale][top_method[0]]} ({m(top_method[1])}).")
        if n_over:
            names = sorted({c["patient"] for c in overdue["charges"]})[:3]
            highlights.append(f"Cobrar primeiro: {', '.join(names)}.")
        labels = ("Receitas", "Despesas", "Saldo", f"Receitas de {prev_label}", "Variação das receitas")
        labels += ("Cobranças vencidas", "Valor vencido", "Maior despesa")
    else:
        through = f" (through {date.fromisoformat(end).strftime('%b %d')})" if partial else ""
        trend = "up" if change >= 0 else "down"
        summary = (
            f"In {label}{through}, the clinic received {m(inc)} and spent {m(exp)}, for a net of {m(net)}. "
            f"Income was {trend} {m(abs(change))}{f' ({pct})' if pct else ''} from {prev_label}"
            f"{', which is a complete month' if partial else ''}. "
            f"There are {n_over} overdue charges, {m(owed)} owed in total."
        )
        highlights = []
        if top_exp:
            highlights.append(f"Largest expense: {top_exp['category']} ({m(top_exp['total'])}).")
        if top_method:
            highlights.append(f"Main payment method: {_METHODS[locale][top_method[0]]} ({m(top_method[1])}).")
        if n_over:
            names = sorted({c["patient"] for c in overdue["charges"]})[:3]
            highlights.append(f"Follow up first: {', '.join(names)}.")
        labels = ("Income", "Expenses", "Net", f"Income in {prev_label}", "Change in income")
        labels += ("Overdue charges", "Overdue amount", "Largest expense")

    figures = [
        _figure(labels[0], inc, "money", "get_financial_summary", month_args),
        _figure(labels[1], exp, "money", "get_financial_summary", month_args),
        _figure(labels[2], net, "money", "get_financial_summary", month_args),
        _figure(labels[3], p_inc, "money", "get_financial_summary", prev_args),
        _figure(labels[4], change, "money", "get_financial_summary", month_args),
        _figure(labels[5], n_over, "count", "list_pending_charges", over_args),
        _figure(labels[6], owed, "money", "list_pending_charges", over_args),
    ]
    if top_exp:
        figures.append(_figure(labels[7], top_exp["total"], "money", "get_financial_summary", month_args))
    return {
        "summary": summary,
        "highlights": highlights,
        "figures": figures,
        "period_start": month["start"],
        "period_end": end,
        "confidence": "high",
    }


class _Messages:
    def create(self, *, system: str | list[dict[str, Any]], messages: list[dict], **_: Any) -> _Response:
        system = system_text(system)
        locale = "pt" if "Brazilian Portuguese" in system else "en"
        currency = "BRL" if "Currency: BRL" in system else "USD"
        start, previous, end = (rx.search(system) for rx in (_START, _PREVIOUS, _END))
        if not (start and previous and end):
            raise ValueError("mock report: unexpected system prompt")
        month_args = {"period": "month", "date": start.group(1)}
        prev_args = {"period": "month", "date": previous.group(1)}
        last = messages[-1]["content"]

        if isinstance(last, str):  # the request: ask for the three tool calls at once
            calls = [
                ("get_financial_summary", month_args),
                ("get_financial_summary", prev_args),
                ("list_pending_charges", {"overdue_only": True}),
            ]
            blocks = [
                _Block(type="tool_use", id=f"toolu_report_{i}", name=n, input=a) for i, (n, a) in enumerate(calls)
            ]
            return _Response(blocks, "tool_use")

        results = {r["tool_use_id"]: r for r in last if r.get("type") == "tool_result"}
        if any(r.get("is_error") for r in results.values()) or len(results) != 3:
            text = "Não consegui gerar o relatório." if locale == "pt" else "I could not build the report."
            report = {
                "summary": text,
                "highlights": [],
                "figures": [],
                "period_start": "",
                "period_end": "",
                "confidence": "low",
            }
        else:
            data = [json.loads(results[f"toolu_report_{i}"]["content"]) for i in range(3)]
            report = compose_report(data[0], month_args, data[1], prev_args, data[2], end.group(1), locale, currency)
        return _Response([_Block(type="text", text=json.dumps(report))], "end_turn")


class _Beta:
    def __init__(self) -> None:
        self.messages = _Messages()


class MockReportAnthropic:
    """Duck-types `anthropic.Anthropic` for the report loop: `client.beta.messages.create(...)`."""

    def __init__(self) -> None:
        self.beta = _Beta()
