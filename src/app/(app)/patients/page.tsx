import { Pencil, Plus, Search } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Badge, Empty, PageHeader } from "@/components/ui";
import { localeContext } from "@/i18n/server";
import { requireSession } from "@/lib/auth";
import { formatter } from "@/lib/format";
import { patientPath } from "@/lib/route-ids";
import { ageOn, formatPhone } from "@/lib/validation";
import { listPatients, type PatientFilter } from "@/server/data";

export default async function PatientsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  const { clinicId } = await requireSession();
  const { locale, today, phone } = await localeContext();
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 100);
  const status: PatientFilter = sp.status === "archived" || sp.status === "all" ? sp.status : "active";
  const t = await getTranslations("patients");
  const tc = await getTranslations("common");
  const f = formatter(locale);
  const rows = await listPatients(clinicId, q, status);
  return (
    <>
      <PageHeader
        title={t("title")}
        actions={
          <Link href="/patients/new" className="btn-primary">
            <Plus className="size-4" aria-hidden /> {t("new")}
          </Link>
        }
      />
      <form className="card mb-4 flex flex-wrap items-center gap-3 py-3">
        <div className="relative min-w-64 flex-1">
          <Search className="absolute left-3 top-2.5 size-4 text-zinc-400" aria-hidden />
          <input
            className="input pl-9"
            name="q"
            defaultValue={q}
            placeholder={t("searchPlaceholder")}
            aria-label={t("searchPlaceholder")}
            maxLength={100}
          />
        </div>
        <select className="input w-40" name="status" defaultValue={status} aria-label={t("filterActive")}>
          <option value="active">{t("filterActive")}</option>
          <option value="archived">{t("filterArchived")}</option>
          <option value="all">{t("filterAll")}</option>
        </select>
        <button className="btn-secondary" type="submit">
          {tc("search")}
        </button>
      </form>
      {rows.length === 0 ? (
        <Empty>{t("noResults")}</Empty>
      ) : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full">
            <thead className="border-b bg-zinc-50">
              <tr>
                <th className="th">{t("fullName")}</th>
                <th className="th">{t("phone")}</th>
                <th className="th">{t("birthDate")}</th>
                <th className="th">{t("email")}</th>
                <th className="th">{t("since")}</th>
                <th className="th">
                  <span className="sr-only">{tc("actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((p) => (
                <tr key={p.id} className="hover:bg-brand-50/50">
                  <td className="td font-semibold">
                    <Link href={patientPath(p.id)} className="hover:text-brand-700">
                      {p.fullName}
                    </Link>{" "}
                    {p.archivedAt && <Badge>{t("archived")}</Badge>}
                  </td>
                  <td className="td tabular-nums">{formatPhone(p.phone, phone)}</td>
                  <td className="td">
                    {p.birthDate ? `${f.date(p.birthDate)} · ${t("age", { age: ageOn(p.birthDate, today) })}` : "—"}
                  </td>
                  <td className="td">{p.email ?? "—"}</td>
                  <td className="td">{f.date(p.createdAt.toISOString().slice(0, 10))}</td>
                  <td className="td text-right">
                    <Link
                      href={patientPath(p.id, "edit")}
                      className="btn-ghost px-2"
                      aria-label={`${tc("edit")} ${p.fullName}`}
                      title={tc("edit")}
                    >
                      <Pencil className="size-4" aria-hidden />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
