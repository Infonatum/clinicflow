"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { setLocale } from "@/actions/locale";

export function LocaleSwitcher() {
  const locale = useLocale();
  const t = useTranslations("app");
  const [pending, start] = useTransition();
  return (
    <label className="flex items-center gap-2 text-sm text-zinc-600">
      <span className="sr-only">{t("language")}</span>
      <select
        aria-label={t("language")}
        className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm"
        value={locale}
        disabled={pending}
        onChange={(e) => start(() => setLocale(e.target.value))}
      >
        <option value="en">English</option>
        <option value="pt">Português</option>
      </select>
    </label>
  );
}
