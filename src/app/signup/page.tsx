import { headers } from "next/headers";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { SignupForm } from "@/components/AuthForms";
import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import { captchaSiteKey } from "@/lib/captcha";
import { signupEnabled } from "@/lib/signup";

export default async function SignupPage() {
  const t = await getTranslations("auth");
  const siteKey = captchaSiteKey();
  const nonce = (await headers()).get("x-nonce") ?? "";
  return (
    <div className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-6">
      <div className="mb-6 flex items-center justify-between">
        <Link href="/" className="text-xl font-extrabold text-brand-800">
          ClinicFlow
        </Link>
        <LocaleSwitcher />
      </div>
      <div className="card">
        <h1 className="mb-4 text-xl font-bold">{t("signupTitle")}</h1>
        <SignupForm demoOnly={!signupEnabled()} captcha={siteKey ? { siteKey, nonce } : undefined} />
        <p className="mt-4 text-sm text-zinc-500">
          {t("haveAccount")}{" "}
          <Link className="font-semibold text-brand-700" href="/login">
            {t("loginTitle")}
          </Link>
        </p>
      </div>
    </div>
  );
}
