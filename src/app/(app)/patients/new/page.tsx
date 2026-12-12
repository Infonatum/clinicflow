import { getTranslations } from "next-intl/server";
import { PatientForm } from "@/components/PatientForm";
import { PageHeader } from "@/components/ui";

export default async function NewPatientPage() {
  const t = await getTranslations("patients");
  return (
    <>
      <PageHeader title={t("new")} />
      <PatientForm />
    </>
  );
}
