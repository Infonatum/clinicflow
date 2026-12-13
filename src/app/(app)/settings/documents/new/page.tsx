import { getTranslations } from "next-intl/server";
import { DocumentForm } from "@/components/DocumentForm";
import { PageHeader } from "@/components/ui";

export default async function NewDocumentPage() {
  const t = await getTranslations("documents");
  return (
    <>
      <PageHeader title={t("new")} subtitle={t("intro")} />
      <DocumentForm />
    </>
  );
}
