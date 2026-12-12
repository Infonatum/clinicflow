import { getTranslations } from "next-intl/server";
import { NewChargeButton } from "@/components/ChargeActions";
import { ChargesTable } from "@/components/ChargesTable";
import { Empty, PageHeader, Stat } from "@/components/ui";
import { localeContext } from "@/i18n/server";
import { requireSession } from "@/lib/auth";
import { formatter } from "@/lib/format";
import { listCharges } from "@/server/data";
import { formOptions } from "@/server/options";

export default async function ChargesPage() {
  const { clinicId } = await requireSession();
  const { locale, today } = await localeContext();
  const t = await getTranslations();
  const f = formatter(locale);
  const [rows, options] = await Promise.all([listCharges(clinicId, { status: "open" }), formOptions(clinicId, locale)]);
  const total = rows.reduce((s, c) => s + c.remainingCents, 0);
  const overdue = rows.filter((c) => c.dueDate < today).length;
  return (
    <>
      <PageHeader
        title={t("charges.title")}
        subtitle={t("charges.subtitle")}
        actions={<NewChargeButton patients={options.patients} today={today} />}
      />
      <div className="mb-6 grid gap-4 md:grid-cols-2">
        <Stat label={t("charges.totalOpen")} value={f.money(total)} />
        <Stat
          label={t("dashboard.openCharges")}
          value={`${rows.length} · ${t("dashboard.overdueCount", { count: overdue })}`}
          tone={overdue ? "red" : "neutral"}
        />
      </div>
      {rows.length === 0 ? (
        <Empty>{t("charges.noneOpen")}</Empty>
      ) : (
        <div className="card p-0">
          <ChargesTable rows={rows} locale={locale} today={today} />
        </div>
      )}
    </>
  );
}
