import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PatientForm } from "@/components/PatientForm";
import { PageHeader } from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { routeId } from "@/lib/route-ids";
import { getPatient, NotFoundError } from "@/server/data";

export default async function EditPatientPage({ params }: { params: Promise<{ id: string }> }) {
  const { clinicId } = await requireSession();
  const id = routeId((await params).id) ?? notFound();
  const t = await getTranslations("patients");
  const patient = await getPatient(clinicId, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  return (
    <>
      <PageHeader title={t("editTitle")} />
      <PatientForm patient={patient} />
    </>
  );
}
