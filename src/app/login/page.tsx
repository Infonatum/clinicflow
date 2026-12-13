import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { DemoButton, LoginForm } from "@/components/AuthForms";
import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import { signupEnabled } from "@/lib/signup";

export default async function LoginPage() {
  const t = await getTranslations();
  return (
    <div className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-6">
      <div className="mb-6 flex items-center justify-between">
        <Link href="/" className="text-xl font-extrabold text-brand-800">
          ClinicFlow
        </Link>
        <LocaleSwitcher />
      </div>
      <div className="card">
        <h1 className="mb-4 text-xl font-bold">{t("auth.loginTitle")}</h1>
        <LoginForm demoOnly={!signupEnabled()} />
        <p className="mt-4 text-sm text-zinc-500">
          {t("auth.noAccount")}{" "}
          <Link className="font-semibold text-brand-700" href="/signup">
            {t("landing.signUp")}
          </Link>
        </p>
      </div>
      <div className="mt-4 text-center">
        <DemoButton label={t("landing.tryDemo")} className="btn-secondary w-full" />
      </div>
    </div>
  );
}
