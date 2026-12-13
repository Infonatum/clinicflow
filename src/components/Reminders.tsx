"use client";

import { CheckCircle2, Send, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import {
  dismissReminder,
  type ReminderRunResult,
  saveReminder,
  sendReminder,
  suggestReminders,
} from "@/actions/reminders";
import type { ActionResult } from "@/actions/result";
import { patientPath } from "@/lib/route-ids";
import { REMINDER_MAX } from "@/lib/validation";
import { useFormat } from "./format";
import { Badge, Empty } from "./ui";

export function SuggestRemindersButton({ disabled }: { disabled: boolean }) {
  const t = useTranslations();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ReminderRunResult>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        className="btn-primary"
        disabled={disabled || pending}
        onClick={() => start(async () => setResult(await suggestReminders()))}
      >
        <Sparkles className="size-4" aria-hidden /> {pending ? t("collections.drafting") : t("collections.suggest")}
      </button>
      <p className="max-w-xs text-right text-xs text-zinc-500" aria-live="polite">
        {result?.error ? (
          <span className="text-red-600">{t(result.error as never)}</span>
        ) : result?.ok ? (
          [
            t("collections.saved", { count: result.saved ?? 0 }),
            result.skipped ? t("collections.skipped", { count: result.skipped }) : "",
          ]
            .filter(Boolean)
            .join(" ")
        ) : disabled ? (
          t("collections.noneOverdue")
        ) : (
          ""
        )}
      </p>
    </div>
  );
}

type DraftRow = {
  id: string;
  patientId: string;
  patientName: string;
  overdueCents: number;
  chargeCount: number;
  oldestDueDate: string;
  message: string;
  draftMessage: string;
  mock: boolean;
};

export function ReminderList({ rows }: { rows: DraftRow[] }) {
  const t = useTranslations("collections");
  if (rows.length === 0) return <Empty>{t("noDrafts")}</Empty>;
  return (
    <section className="mb-10 space-y-4" aria-label={t("drafts")}>
      <h2 className="font-bold">
        {t("drafts")} <span className="font-normal text-zinc-500">({rows.length})</span>
      </h2>
      {rows.map((r) => (
        <ReminderCard key={r.id} row={r} />
      ))}
    </section>
  );
}

function ReminderCard({ row }: { row: DraftRow }) {
  const t = useTranslations();
  const f = useFormat();
  const [message, setMessage] = useState(row.message);
  const [pending, start] = useTransition();
  const [state, setState] = useState<ActionResult>(null);
  const dirty = message !== row.message;
  const error = state?.error ?? Object.values(state?.fieldErrors ?? {})[0];
  const run = (fn: () => Promise<ActionResult>) => start(async () => setState(await fn()));
  return (
    <article className="card space-y-3">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Link href={patientPath(row.patientId)} className="font-semibold text-brand-800 hover:underline">
            {row.patientName}
          </Link>
          <p className="text-sm text-zinc-500">
            {t("collections.overdueLine", {
              amount: f.money(row.overdueCents),
              count: row.chargeCount,
              date: f.date(row.oldestDueDate),
            })}
          </p>
        </div>
        <div className="flex gap-1">
          <Badge tone={row.mock ? "amber" : "brand"}>
            {row.mock ? t("collections.mockDraft") : t("collections.aiDraft")}
          </Badge>
          {message !== row.draftMessage && <Badge>{t("collections.edited")}</Badge>}
        </div>
      </header>
      <label className="sr-only" htmlFor={`msg-${row.id}`}>
        {t("collections.message")}
      </label>
      <textarea
        id={`msg-${row.id}`}
        className="input min-h-32 leading-relaxed"
        value={message}
        maxLength={REMINDER_MAX}
        onChange={(e) => setMessage(e.target.value)}
        disabled={pending}
      />
      {error && <p className="text-sm text-red-600">{t(error as never)}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {dirty && (
          <button
            type="button"
            className="btn-secondary"
            disabled={pending}
            onClick={() => run(() => saveReminder(row.id, message))}
          >
            {t("collections.saveEdit")}
          </button>
        )}
        <button
          type="button"
          className="btn-ghost"
          disabled={pending}
          onClick={() => run(() => dismissReminder(row.id))}
        >
          <X className="size-4" aria-hidden /> {t("collections.dismiss")}
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={pending || !message.trim()}
          onClick={() => run(() => sendReminder(row.id, message))}
        >
          <Send className="size-4" aria-hidden /> {t("collections.approveSend")}
        </button>
      </div>
    </article>
  );
}

type HistoryRow = {
  id: string;
  patientId: string;
  patientName: string;
  overdueCents: number;
  status: "draft" | "sent" | "dismissed";
  decidedAt: string;
  message: string;
  edited: boolean;
};

export function ReminderHistory({ rows }: { rows: HistoryRow[] }) {
  const t = useTranslations("collections");
  const f = useFormat();
  if (rows.length === 0) return null;
  return (
    <section aria-label={t("history")}>
      <h2 className="mb-1 font-bold">{t("history")}</h2>
      <p className="mb-3 text-sm text-zinc-500">{t("historyNote")}</p>
      <div className="card divide-y divide-zinc-100 p-0">
        {rows.map((h) => (
          <details key={h.id} className="px-4 py-3">
            <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
              {h.status === "sent" ? (
                <Badge tone="green">
                  <CheckCircle2 className="mr-1 size-3" aria-hidden /> {t("statusSent")}
                </Badge>
              ) : (
                <Badge>{t("statusDismissed")}</Badge>
              )}
              <Link href={patientPath(h.patientId)} className="font-medium hover:underline">
                {h.patientName}
              </Link>
              <span className="text-zinc-500">{f.money(h.overdueCents)}</span>
              {h.edited && <span className="text-xs text-zinc-500">· {t("edited")}</span>}
              <span className="ml-auto text-xs text-zinc-500">{h.decidedAt && f.dateTime(new Date(h.decidedAt))}</span>
            </summary>
            <p className="mt-2 whitespace-pre-line text-sm text-zinc-700">{h.message}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
