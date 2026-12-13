import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { formatter } from "@/lib/format";
import type { Locale } from "@/lib/locale";
import { patientPath } from "@/lib/route-ids";
import type { ChargeView } from "@/server/data";
import { CancelChargeButton, PaymentLinkButton } from "./ChargeActions";
import { Badge } from "./ui";

export async function ChargesTable({
  rows,
  locale,
  today,
  showPatient = true,
}: {
  rows: ChargeView[];
  locale: Locale;
  today: string;
  showPatient?: boolean;
}) {
  const t = await getTranslations();
  const f = formatter(locale);
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead className="border-b bg-zinc-50">
          <tr>
            {showPatient && <th className="th">{t("common.patient")}</th>}
            <th className="th">{t("common.description")}</th>
            <th className="th">{t("charges.dueDate")}</th>
            <th className="th text-right">{t("common.amount")}</th>
            <th className="th text-right">{t("charges.remaining")}</th>
            <th className="th">{t("common.status")}</th>
            <th className="th no-print">
              <span className="sr-only">{t("common.actions")}</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((c) => {
            const overdue = c.status === "open" && c.dueDate < today;
            return (
              <tr key={c.id}>
                {showPatient && (
                  <td className="td font-semibold">
                    <Link className="hover:text-brand-700" href={patientPath(c.patientId)}>
                      {c.patientName}
                    </Link>
                  </td>
                )}
                <td className="td">{c.description}</td>
                <td className="td whitespace-nowrap">{f.date(c.dueDate)}</td>
                <td className="td text-right tabular-nums">{f.money(c.amountCents)}</td>
                <td className="td text-right font-semibold tabular-nums">{f.money(c.remainingCents)}</td>
                <td className="td">
                  {c.status === "open" &&
                    (overdue ? (
                      <Badge tone="red">{t("charges.overdue")}</Badge>
                    ) : (
                      <Badge tone="amber">{t("charges.statusOpen")}</Badge>
                    ))}
                  {c.status === "paid" && <Badge tone="green">{t("charges.statusPaid")}</Badge>}
                  {c.status === "cancelled" && <Badge>{t("charges.statusCancelled")}</Badge>}
                </td>
                <td className="td no-print">
                  {c.status === "open" && (
                    <div className="flex items-center justify-end gap-1">
                      <PaymentLinkButton chargeId={c.id} />
                      {c.paidCents === 0 && <CancelChargeButton chargeId={c.id} />}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
