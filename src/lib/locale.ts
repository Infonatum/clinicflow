/** Language drives currency, time zone and which Brazil-specific fields are shown (spec §2). */
export const LOCALES = ["en", "pt"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "cf_locale";

/**
 * Every payment method stored in the database, in the order of the Postgres enum `payment_method`
 * (new values are only ever appended). Each language offers its own subset, in its own order.
 */
export const PAYMENT_METHODS = ["card", "cash", "pix", "check", "ach", "zelle_venmo", "hsa_fsa"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const LOCALE_SETTINGS = {
  en: {
    intl: "en-US",
    currency: "USD",
    timeZone: "UTC",
    // US private practice: no Pix; HSA/FSA cards and P2P apps are common for patient collections.
    paymentMethods: ["card", "cash", "check", "ach", "zelle_venmo", "hsa_fsa"],
    showTaxId: false,
    phone: "us",
  },
  pt: {
    intl: "pt-BR",
    currency: "BRL",
    timeZone: "America/Sao_Paulo",
    paymentMethods: ["card", "cash", "pix", "ach", "check"],
    showTaxId: true,
    phone: "br",
  },
} as const satisfies Record<Locale, { paymentMethods: readonly PaymentMethod[]; [key: string]: unknown }>;

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

export function settingsFor(locale: Locale) {
  return LOCALE_SETTINGS[locale];
}

/** Methods offered when recording an entry; a method from another language is kept when editing. */
export function paymentMethodsFor(locale: Locale, current?: PaymentMethod | null): PaymentMethod[] {
  const list: PaymentMethod[] = [...LOCALE_SETTINGS[locale].paymentMethods];
  if (current && !list.includes(current)) list.push(current);
  return list;
}
