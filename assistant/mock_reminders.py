"""A scripted stand-in for Claude in the collection agent (assistant/reminders.py), used without ANTHROPIC_API_KEY.

It goes through the same loop as the real model: it asks for `list_pending_charges` (overdue only), the agent runs
the tool on the clinic's database, and each draft is filled in from a fixed template with that patient's figures,
so the agent's grounding checks still apply. No network call, no tokens. The app labels these drafts as demo
drafts.
"""

from __future__ import annotations

import json
import re
from datetime import date
from typing import Any

from .mock_model import MOCK_MODEL, _Block, _Response, money, system_text

_CLINIC = re.compile(r'clinic called "(.*?)"')


def _date(iso: str, pt: bool) -> str:
    d = date.fromisoformat(iso)
    return d.strftime("%d/%m/%Y") if pt else d.strftime("%m/%d/%Y")


def compose_message(patient: dict, clinic: str, pt: bool, currency: str) -> str:
    """One reminder from the patient's overdue charges (as grouped by reminders.overdue_by_patient)."""
    first = patient["patient_name"].split()[0]
    charges = sorted(patient["charges"], key=lambda c: c["due_date"])
    total = money(patient["overdue_cents"], currency)
    oldest = _date(charges[0]["due_date"], pt)
    if pt:
        if len(charges) == 1:
            what = f"o valor de {total} referente a {charges[0]['description']}, com vencimento em {oldest}"
        else:
            what = f"{len(charges)} cobranças em aberto, somando {total}, a mais antiga com vencimento em {oldest}"
        return (
            f"Olá, {first}! Aqui é da {clinic}. Notamos que ainda consta {what}. "
            "Se você já pagou, por favor desconsidere esta mensagem. "
            f"Se preferir, podemos combinar um parcelamento. Obrigado! Equipe {clinic}"
        )
    if len(charges) == 1:
        what = f"{total} for {charges[0]['description']}, due on {oldest}"
    else:
        what = f"{len(charges)} open charges totaling {total}, the oldest due on {oldest}"
    return (
        f"Hi {first}, this is a friendly reminder from {clinic}. Our records show {what}. "
        "If you have already paid, please disregard this message. "
        f"We're happy to set up a payment plan if that helps. Thank you! The {clinic} team"
    )


class _Messages:
    def create(self, *, system: str | list[dict[str, Any]], messages: list[dict], **_: Any) -> _Response:
        from .reminders import MAX_DRAFTS, overdue_by_patient  # circular at import time

        system = system_text(system)
        pt = "Brazilian Portuguese" in system
        currency = "BRL" if "(BRL)" in system else "USD"
        clinic = (_CLINIC.search(system) or [None, "the clinic"])[1]
        last = messages[-1]["content"]
        if isinstance(last, str):
            block = _Block(type="tool_use", id="toolu_mock_reminders", name="list_pending_charges")
            block.input = {"overdue_only": True}
            return _Response([block], "tool_use")

        result = next((r for r in last if isinstance(r, dict) and r.get("type") == "tool_result"), None)
        if result is None or result.get("is_error"):
            return self._final({"summary": "", "drafts": []})
        overdue = overdue_by_patient(json.loads(result["content"]))
        patients = sorted(overdue.values(), key=lambda p: -p["overdue_cents"])[:MAX_DRAFTS]
        drafts = [
            {"patient_id": p["patient_id"], "message": compose_message(p, clinic, pt, currency)} for p in patients
        ]
        n = len(drafts)
        if pt:
            summary = f"{n} pacientes com cobranças vencidas; um lembrete por paciente, para você revisar."
        else:
            summary = f"{n} patients with overdue charges; one reminder each, ready for your review."
        return self._final({"summary": summary, "drafts": drafts})

    @staticmethod
    def _final(payload: dict) -> _Response:
        return _Response([_Block(type="text", text=json.dumps(payload))], "end_turn", model=MOCK_MODEL)


class _Beta:
    def __init__(self) -> None:
        self.messages = _Messages()


class MockReminderModel:
    """Duck-types `anthropic.Anthropic().beta.messages.create(...)` for the collection agent."""

    def __init__(self) -> None:
        self.beta = _Beta()
