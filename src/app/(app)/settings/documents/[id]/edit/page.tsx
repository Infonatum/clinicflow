import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { DocumentForm } from "@/components/DocumentForm";
import { PageHeader } from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { routeId } from "@/lib/route-ids";
import { getClinicDocument, NotFoundError } from "@/server/data";

export default async function EditDocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { clinicId } = await requireSession();
  const id = routeId((await params).id) ?? notFound();
  const t = await getTranslations("documents");
  const document = await getClinicDocument(clinicId, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  return (
    <>
      <PageHeader title={t("editTitle")} subtitle={t("intro")} />
      <DocumentForm document={document} />
    </>
  );
}
