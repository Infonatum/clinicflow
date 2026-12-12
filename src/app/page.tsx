import { BarChart3, CreditCard, MessageSquareText, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { DemoButton } from "@/components/AuthForms";
import { LocaleSwitcher } from "@/components/LocaleSwitcher";

export default async function Landing() {
  const t = await getTranslations("landing");
  const features = [
    { icon: ShieldCheck, text: t("f1") },
    { icon: CreditCard, text: t("f2") },
    { icon: MessageSquareText, text: t("f3") },
  ];
  return (
    <div className="min-h-screen bg-gradient-to-b from-brand-50 to-white">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-5">
        <span className="text-xl font-extrabold text-brand-800">ClinicFlow</span>
        <div className="flex items-center gap-4">
          <LocaleSwitcher />
          <Link href="/login" className="btn-ghost">
            {t("logIn")}
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-6 pb-20 pt-10">
        <span className="mb-4 inline-block rounded-full bg-brand-100 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-brand-800">
          {t("mvpBadge")}
        </span>
        <h1 className="max-w-3xl text-4xl font-extrabold tracking-tight text-zinc-900 md:text-5xl">{t("headline")}</h1>
        <ul className="mt-6 max-w-2xl space-y-2 text-lg text-zinc-600">
          <li>{t("line1")}</li>
          <li>{t("line2")}</li>
          <li>{t("line3")}</li>
        </ul>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <DemoButton label={t("tryDemo")} />
          <Link href="/signup" className="btn-secondary px-6 py-3 text-base">
            {t("signUp")}
          </Link>
        </div>
        <p className="mt-3 text-sm text-zinc-500">{t("noSignup")}</p>
        <section className="mt-16">
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <BarChart3 className="size-5 text-brand-700" aria-hidden /> {t("features")}
          </h2>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {features.map(({ icon: Icon, text }) => (
              <div key={text} className="card flex gap-3">
                <Icon className="size-5 shrink-0 text-brand-700" aria-hidden />
                <p className="text-sm text-zinc-700">{text}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
