import { getTranslations } from "next-intl/server";
import { ChangePasswordForm } from "@/components/ChangePasswordForm";
import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import { SettingsForm } from "@/components/SettingsForm";
import { PageHeader } from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { getClinic } from "@/server/data";

export default async function SettingsPage() {
  const session = await requireSession();
  const clinic = await getClinic(session.clinicId);
  const t = await getTranslations();
  return (
    <>
      <PageHeader title={t("settings.title")} />
      <div className="card mb-6">
        <SettingsForm name={clinic.name} disabled={session.isDemo} />
      </div>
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
