"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { removeEntry } from "@/actions/domain";
import { useFormat } from "./format";
import { Badge } from "./ui";

export type EntryRow = {
  id: string;
  date: string;
  type: "income" | "expense";
  description: string;
  category: string;
  amountCents: number;
  paymentMethod: "card" | "cash" | "pix";
  patientId: string | null;
  chargeId: string | null;
  source: "manual" | "stripe";
  patientName: string | null;
};

export function useCategoryLabel() {
  const t = useTranslations("categories");
  return (c: string) => (c && t.has(c as never) ? t(c as never) : c || t("Uncategorized"));
}

export function EntriesTable({
  rows,
  showDate,
  onEdit,
}: {
  rows: EntryRow[];
  showDate?: boolean;
  onEdit?: (r: EntryRow) => void;
}) {
  const t = useTranslations();
  const f = useFormat();
  const cat = useCategoryLabel();
  const [pending, start] = useTransition();
  const del = (r: EntryRow) => {
    const msg =
      r.source === "stripe"
        ? `${t("cash.deleteStripeWarning")}\n\n${t("common.confirmDelete")}`
        : t("common.confirmDelete");
    if (window.confirm(msg)) start(async () => void (await removeEntry(r.id)));
  };
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead className="border-b bg-zinc-50">
          <tr>
            {showDate && <th className="th">{t("common.date")}</th>}
            <th className="th">{t("common.description")}</th>
            <th className="th">{t("common.category")}</th>
            <th className="th">{t("common.method")}</th>
            <th className="th text-right">{t("common.amount")}</th>
            {onEdit && (
              <th className="th no-print">
                <span className="sr-only">{t("common.actions")}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r) => (
            <tr key={r.id}>
              {showDate && <td className="td whitespace-nowrap">{f.date(r.date)}</td>}
              <td className="td">
                <div className="font-medium">{r.description}</div>
                {r.patientName && <div className="text-xs text-zinc-500">{r.patientName}</div>}
                {r.source === "stripe" && <Badge tone="brand">{t("cash.stripeEntry")}</Badge>}
              </td>
              <td className="td">{cat(r.category)}</td>
              <td className="td">
                {t(`methods.${r.paymentMethod === "pix" && !f.settings.showPix ? "pixForeign" : r.paymentMethod}`)}
              </td>
              <td
                className={`td text-right font-semibold tabular-nums ${r.type === "income" ? "text-emerald-700" : "text-red-700"}`}
              >
                {r.type === "expense" ? "−" : ""}
                {f.money(r.amountCents)}
              </td>
              {onEdit && (
                <td className="td no-print whitespace-nowrap text-right">
                  {r.source === "manual" && (
                    <button
                      type="button"
                      className="btn-ghost px-2"
                      onClick={() => onEdit(r)}
                      aria-label={t("common.edit")}
                    >
                      <Pencil className="size-4" aria-hidden />
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-ghost px-2 text-red-600"
                    disabled={pending}
                    onClick={() => del(r)}
                    aria-label={t("common.delete")}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
