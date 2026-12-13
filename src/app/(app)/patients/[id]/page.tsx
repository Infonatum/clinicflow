import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { NewChargeButton, RecordPaymentButton } from "@/components/ChargeActions";
import { ChargesTable } from "@/components/ChargesTable";
import { PatientActions } from "@/components/PatientActions";
import { PatientPayments } from "@/components/PatientPayments";
import { Badge, Empty, PageHeader, Stat } from "@/components/ui";
import { localeContext } from "@/i18n/server";
import { requireSession } from "@/lib/auth";
import { formatter } from "@/lib/format";
import { routeId } from "@/lib/route-ids";
import { ageOn, formatPhone } from "@/lib/validation";
import { getPatient, listCharges, NotFoundError, patientPayments } from "@/server/data";
import { formOptions } from "@/server/options";

export default async function PatientPage({ params }: { params: Promise<{ id: string }> }) {
  const { clinicId } = await requireSession();
  const { locale, today, phone, showTaxId } = await localeContext();
  const id = routeId((await params).id) ?? notFound();
  const t = await getTranslations();
  const f = formatter(locale);
  const patient = await getPatient(clinicId, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const [charges, payments, options] = await Promise.all([
    listCharges(clinicId, { patientId: id }),
    patientPayments(clinicId, id),
    formOptions(clinicId, locale),
  ]);
  const open = charges.filter((c) => c.status === "open");
  const balance = open.reduce((s, c) => s + c.remainingCents, 0);
  const paid = payments.filter((p) => p.type === "income").reduce((s, p) => s + p.amountCents, 0);
  const archived = patient.archivedAt !== null;
  return (
    <>
      <PageHeader
        title={patient.fullName}
        subtitle={[
          formatPhone(patient.phone, phone),
          patient.email,
          patient.birthDate
            ? `${f.date(patient.birthDate)} (${t("patients.age", { age: ageOn(patient.birthDate, today) })})`
            : null,
          showTaxId && patient.taxId ? `CPF ${patient.taxId}` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <PatientActions
            id={patient.id}
            archived={archived}
            canDelete={charges.length === 0 && payments.length === 0}
          />
        }
      />
      {archived && (
        <div className="mb-4">
          <Badge>{t("patients.archived")}</Badge>
        </div>
      )}
      {patient.notes && <div className="card mb-6 whitespace-pre-wrap text-sm text-zinc-700">{patient.notes}</div>}
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Stat label={t("patients.balance")} value={f.money(balance)} tone={balance > 0 ? "red" : "neutral"} />
        <Stat label={t("patients.totalPaid")} value={f.money(paid)} tone="green" />
        <Stat label={t("patients.since")} value={f.date(patient.createdAt.toISOString().slice(0, 10))} />
      </div>
      {!archived && (
        <div className="no-print mb-6 flex flex-wrap gap-2">
          <NewChargeButton patients={options.patients} defaultPatientId={patient.id} today={today} />
          <RecordPaymentButton
            label={t("patients.recordPayment")}
            value={{
              type: "income",
              date: today,
              description: "",
              category: "Consultation",
              patientId: patient.id,
              chargeId: open[0]?.id ?? null,
              amountCents: open[0]?.remainingCents,
            }}
            categories={options.categories}
            patients={options.patients}
            charges={options.charges.filter((c) => c.patientId === patient.id)}
          />
        </div>
      )}
      <h2 className="mb-2 font-bold">{t("patients.charges")}</h2>
      {charges.length === 0 ? (
        <Empty>{t("common.none")}</Empty>
      ) : (
        <div className="card mb-6 p-0">
          <ChargesTable rows={charges} locale={locale} today={today} showPatient={false} />
        </div>
      )}
      <h2 className="mb-2 mt-6 font-bold">{t("patients.payments")}</h2>
      {payments.length === 0 ? (
        <Empty>{t("common.none")}</Empty>
      ) : (
        <div className="card p-0">
          <PatientPayments rows={payments.map((p) => ({ ...p, patientName: null }))} />
        </div>
      )}
    </>
  );
}
