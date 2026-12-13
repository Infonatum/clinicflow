import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { DocumentForm } from "@/components/DocumentForm";
import { PageHeader } from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { getClinicDocument, NotFoundError } from "@/server/data";

export default async function EditDocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { clinicId } = await requireSession();
  // Sandbox ids contain ":" ("sb-<token>:demo-doc-..."), which arrives percent-encoded in the route param.
  const raw = (await params).id;
  let id: string;
  try {
    id = decodeURIComponent(raw);
  } catch {
    notFound(); // a malformed escape is just a missing document
  }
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
