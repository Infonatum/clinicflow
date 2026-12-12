/** Language drives currency, time zone and which Brazil-specific fields are shown (spec §2). */
export const LOCALES = ["en", "pt"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "cf_locale";

export const LOCALE_SETTINGS = {
  en: { intl: "en-US", currency: "USD", timeZone: "UTC", showPix: false, showTaxId: false, phone: "international" },
  pt: { intl: "pt-BR", currency: "BRL", timeZone: "America/Sao_Paulo", showPix: true, showTaxId: true, phone: "br" },
} as const satisfies Record<Locale, unknown>;

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

export function settingsFor(locale: Locale) {
  return LOCALE_SETTINGS[locale];
}
