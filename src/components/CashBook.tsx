"use client";

import { ArrowDownCircle, ArrowUpCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import { EntriesTable, type EntryRow } from "./EntriesTable";
import { EntryForm, type EntryFormValue, type Option } from "./EntryForm";
import { Panel } from "./Panel";
import { Empty } from "./ui";

export function CashBook({
  title,
  day,
  rows,
  categories,
  patients,
  charges,
}: {
  title?: string;
  day: string;
  rows: EntryRow[];
  categories: { income: string[]; expense: string[] };
  patients: Option[];
  charges: Option[];
}) {
  const t = useTranslations("cash");
  const [editing, setEditing] = useState<EntryFormValue | null>(null);
  const close = useCallback(() => setEditing(null), []);
  const blank = (type: "income" | "expense"): EntryFormValue => ({ type, date: day, description: "", category: "" });
  return (
    <>
      <div className="no-print mb-4 flex gap-2">
        <button
          type="button"
          className="btn bg-emerald-600 text-white hover:bg-emerald-700"
          onClick={() => setEditing(blank("income"))}
        >
          <ArrowUpCircle className="size-4" aria-hidden /> {t("newIncome")}
        </button>
        <button type="button" className="btn-danger" onClick={() => setEditing(blank("expense"))}>
          <ArrowDownCircle className="size-4" aria-hidden /> {t("newExpense")}
        </button>
      </div>
      <h2 className="mb-2 font-bold">{title ?? t("entries")}</h2>
      {rows.length === 0 ? (
        <Empty>{t("noEntries")}</Empty>
      ) : (
        <div className="card p-0">
          <EntriesTable rows={rows} onEdit={(r) => setEditing({ ...r })} />
        </div>
      )}
      <Panel
        open={editing !== null}
        onClose={close}
        title={editing?.id ? t("editEntry") : editing?.type === "expense" ? t("newExpense") : t("newIncome")}
      >
        {editing && (
          <EntryForm value={editing} categories={categories} patients={patients} charges={charges} onDone={close} />
        )}
      </Panel>
    </>
  );
}
