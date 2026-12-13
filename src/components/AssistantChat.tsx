"use client";

import { CheckCircle2, CircleAlert, FileText, Send } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { type AssistantResponse, assistantResponseSchema } from "@/lib/assistant-schema";
import { useFormat } from "./format";
import { Badge } from "./ui";

type Turn = { question: string; response?: AssistantResponse; error?: string };

export function AssistantChat() {
  const t = useTranslations("assistant");
  const tAll = useTranslations();
  const f = useFormat();
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, setPending] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);

  async function ask(q: string) {
    const text = q.trim();
    if (text.length < 2 || pending) return;
    setPending(true);
    setQuestion("");
    setTurns((ts) => [{ question: text }, ...ts]);
    let turn: Turn = { question: text };
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: text }),
      });
      const json: unknown = await res.json().catch(() => null);
      if (!res.ok) turn.error = (json as { error?: string } | null)?.error ?? "assistant.error";
      else {
        const parsed = assistantResponseSchema.safeParse(json);
        if (parsed.success) {
          turn = { question: text, response: parsed.data };
          if (parsed.data.remaining !== undefined) setRemaining(parsed.data.remaining);
        } else turn.error = "assistant.error";
      }
    } catch {
      turn.error = "assistant.error";
    }
    setTurns((ts) => [turn, ...ts.slice(1)]);
    setPending(false);
  }

  const suggestions = [t("s1"), t("s2"), t("s3"), t("s4")];
  return (
    <div className="@container space-y-6">
      <form
        className="card flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
      >
        <input
          className="input"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={t("placeholder")}
          maxLength={500}
          aria-label={t("placeholder")}
        />
        <button type="submit" className="btn-primary" disabled={pending || question.trim().length < 2}>
          <Send className="size-4" aria-hidden /> {t("ask")}
        </button>
      </form>
      {remaining !== null && <p className="text-xs text-zinc-500">{t("remaining", { count: remaining })}</p>}
      {turns.length === 0 && (
        <div>
          <p className="mb-2 text-sm font-medium text-zinc-600">{t("suggestions")}</p>
          <div className="flex flex-wrap gap-2">
            {suggestions.map((s) => (
              <button key={s} type="button" className="btn-secondary" onClick={() => void ask(s)}>
                {s}
              </button>
            ))}
          </div>
        </div>
      )}
      {turns.map((turn, i) => (
        <div key={`${i}-${turn.question}`} className="card space-y-4">
          <p className="font-semibold text-zinc-800">{turn.question}</p>
          {!turn.response && !turn.error && <p className="animate-pulse text-sm text-zinc-500">{t("thinking")}</p>}
          {turn.error && <p className="text-sm text-red-600">{tAll(turn.error as never)}</p>}
          {turn.response && (
            <>
              {turn.response.mock && (
                <p className="rounded-md bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">{t("mockNotice")}</p>
              )}
              <p className="text-zinc-900">{turn.response.answer.answer}</p>
              {turn.response.answer.figures.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">{t("figures")}</h3>
                  <div className="grid gap-3 @md:grid-cols-3">
                    {turn.response.answer.figures.map((fig) => (
                      <div key={`${fig.label}-${fig.value}`} className="rounded-lg border border-zinc-200 p-3">
                        <div className="text-xs text-zinc-500">{fig.label}</div>
                        <div className="text-xl font-bold tabular-nums">
                          {fig.kind === "money" ? f.money(fig.value) : fig.value}
                        </div>
                        <div className="mt-1 flex items-center gap-1 text-[11px] text-zinc-500">
                          {fig.verified ? (
                            <CheckCircle2 className="size-3 text-emerald-600" aria-hidden />
                          ) : (
                            <CircleAlert className="size-3 text-amber-600" aria-hidden />
                          )}
                          <code className="truncate" title={fig.source.args_json}>
                            {t("source")} {fig.source.tool}({fig.source.args_json})
                          </code>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {turn.response.answer.sources.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">{t("sources")}</h3>
                  <ul className="space-y-1 text-sm">
                    {turn.response.answer.sources.map((s) => (
                      <li key={s.chunk_id} className="flex items-center gap-2">
                        <FileText className="size-3.5 shrink-0 text-zinc-400" aria-hidden />
                        <span className="text-zinc-800">{s.title}</span>
                        <code className="truncate text-[11px] text-zinc-400" title={s.chunk_id}>
                          {s.chunk_id.slice(0, 8)}
                        </code>
                      </li>
                    ))}
                  </ul>
                  {turn.response.retrieval === "demo" && (
                    <p className="mt-2 text-[11px] text-zinc-500">{t("demoRetrieval")}</p>
                  )}
                </div>
              )}
              {turn.response.answer.table.columns.length > 0 && (
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full">
                    <thead className="bg-zinc-50">
                      <tr>
                        {turn.response.answer.table.columns.map((c) => (
                          <th key={c} className="th">
                            {c}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {turn.response.answer.table.rows.map((r, ri) => (
                        <tr key={`${ri}-${r.join("|")}`}>
                          {r.map((cell, ci) => (
                            <td key={`${ci}-${cell}`} className="td">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  tone={
                    turn.response.answer.confidence === "high"
                      ? "green"
                      : turn.response.answer.confidence === "medium"
                        ? "amber"
                        : "red"
                  }
                >
                  {t("confidence", { level: turn.response.answer.confidence })}
                </Badge>
                {turn.response.answer.follow_ups.slice(0, 3).map((q) => (
                  <button
                    key={q}
                    type="button"
                    className="text-xs font-medium text-brand-700 hover:underline"
                    onClick={() => void ask(q)}
                  >
                    {q}
                  </button>
                ))}
              </div>
              <details className="text-xs text-zinc-500">
                <summary className="cursor-pointer">{t("toolCalls")}</summary>
                <ol className="mt-2 list-decimal space-y-1 pl-5 font-mono">
                  {turn.response.tool_calls.map((c, ci) => (
                    <li key={`${ci}-${c.tool}`}>
                      {c.tool}({JSON.stringify(c.args)}){c.error ? " ⚠" : ""}
                    </li>
                  ))}
                </ol>
              </details>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
