import { getTranslations } from "next-intl/server";
import { ReminderHistory, ReminderList, SuggestRemindersButton } from "@/components/Reminders";
import { PageHeader } from "@/components/ui";
import { localeContext } from "@/i18n/server";
import { requireSession } from "@/lib/auth";
import { formatter } from "@/lib/format";
import { listReminders, overdueByPatient } from "@/server/data";

// The collection agent runs inside this page's server action and may take most of a minute.
export const maxDuration = 60;

export default async function CollectionsPage() {
  const { clinicId } = await requireSession();
  const { locale, today } = await localeContext();
  const t = await getTranslations("collections");
  const f = formatter(locale);
  const [{ drafts, history }, overdue] = await Promise.all([
    listReminders(clinicId),
    overdueByPatient(clinicId, today),
  ]);
  const overdueTotal = [...overdue.values()].reduce((s, o) => s + o.overdueCents, 0);
  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={
          overdue.size ? t("subtitle", { count: overdue.size, total: f.money(overdueTotal) }) : t("subtitleNone")
        }
        actions={<SuggestRemindersButton disabled={overdue.size === 0} />}
      />
      <p className="mb-6 rounded-lg border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-900">
        {t("howItWorks")}
      </p>
      <ReminderList
        rows={drafts.map((d) => ({
          id: d.id,
          patientId: d.patientId,
          patientName: d.patientName,
          overdueCents: d.overdueCents,
          chargeCount: d.chargeCount,
          oldestDueDate: d.oldestDueDate,
          message: d.message,
          draftMessage: d.draftMessage,
          mock: d.mock,
        }))}
      />
      <ReminderHistory
        rows={history.map((h) => ({
          id: h.id,
          patientId: h.patientId,
          patientName: h.patientName,
          overdueCents: h.overdueCents,
          status: h.status,
          decidedAt: h.decidedAt?.toISOString() ?? "",
          message: h.message,
          edited: h.message !== h.draftMessage,
        }))}
      />
    </>
  );
}
