import { FileText, Plus } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ChangePasswordForm } from "@/components/ChangePasswordForm";
import { DocumentActions } from "@/components/DocumentActions";
import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import { SettingsForm } from "@/components/SettingsForm";
import { Empty, PageHeader } from "@/components/ui";
import { localeContext } from "@/i18n/server";
import { requireSession } from "@/lib/auth";
import { formatter } from "@/lib/format";
import { getClinic, listClinicDocuments, QUOTAS } from "@/server/data";
import { usesMockEmbedding } from "@/server/embeddings";

export default async function SettingsPage() {
  const session = await requireSession();
  const [clinic, documents] = await Promise.all([getClinic(session.clinicId), listClinicDocuments(session.clinicId)]);
  const t = await getTranslations();
  const f = formatter((await localeContext()).locale);
  const full = documents.length >= QUOTAS.documents;
  return (
    <>
      <PageHeader title={t("settings.title")} />
      <div className="card mb-6">
        <SettingsForm name={clinic.name} disabled={session.isDemo} />
      </div>
      <section id="policy-documents" className="card mb-6 scroll-mt-20 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-bold">{t("documents.title")}</h2>
            <p className="mt-1 max-w-2xl text-sm text-zinc-600">{t("documents.intro")}</p>
          </div>
          {full ? (
            <p className="text-sm text-zinc-500">{t("documents.quotaReached", { max: QUOTAS.documents })}</p>
          ) : (
            <Link href="/settings/documents/new" className="btn-primary">
              <Plus className="size-4" aria-hidden /> {t("documents.add")}
            </Link>
          )}
        </div>
        {documents.length === 0 ? (
          <Empty>{t("documents.empty")}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b bg-zinc-50">
                <tr>
                  <th className="th">{t("documents.docTitle")}</th>
                  <th className="th">{t("documents.language")}</th>
                  <th className="th">{t("documents.passages")}</th>
                  <th className="th">{t("documents.updated")}</th>
                  <th className="th">
                    <span className="sr-only">{t("common.actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {documents.map((d) => (
                  <tr key={d.id}>
                    <td className="td font-semibold">
                      <FileText className="mr-2 inline size-4 text-brand-600" aria-hidden />
                      {d.title}
                    </td>
                    <td className="td">{d.locale === "pt" ? "Português" : "English"}</td>
                    <td className="td">{d.chunks}</td>
                    <td className="td text-sm text-zinc-600">{f.dateTime(d.updatedAt)}</td>
                    <td className="td">
                      <DocumentActions id={d.id} title={d.title} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {usesMockEmbedding() && <p className="text-xs text-zinc-500">{t("documents.retrievalHint")}</p>}
      </section>
      <div className="card mb-6 space-y-2">
        <h2 className="font-bold">{t("app.language")}</h2>
        <LocaleSwitcher />
        <p className="text-sm text-zinc-500">{t("settings.languageHint")}</p>
      </div>
      <div className="card mb-6">
        <h2 className="font-bold">{t("settings.account")}</h2>
        <p className="mt-1 text-sm text-zinc-600">{session.email}</p>
      </div>
      <div className="card">
        <ChangePasswordForm disabled={session.isDemo} />
      </div>
    </>
  );
}
