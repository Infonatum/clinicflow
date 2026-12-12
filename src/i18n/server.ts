import "server-only";
import { cookies } from "next/headers";
import { todayIn } from "@/lib/dates";
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, type Locale, settingsFor } from "@/lib/locale";

export async function currentLocale(): Promise<Locale> {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

export async function localeContext() {
  const locale = await currentLocale();
  const s = settingsFor(locale);
  return { locale, ...s, today: todayIn(s.timeZone) };
}
