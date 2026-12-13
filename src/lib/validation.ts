import { z } from "zod";
import { isIsoDate } from "./dates";
import { type Locale, PAYMENT_METHODS } from "./locale";
import { MAX_AMOUNT_CENTS } from "./money";

// Error messages are i18n keys (messages/*.json -> "errors.*").
const NAME = /^[\p{L}][\p{L}' .-]*$/u;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const MAX_AGE = 120;

export function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

export function isValidName(value: string): boolean {
  const v = normalizeName(value);
  return v.length >= 2 && v.length <= 150 && !/\d/.test(v) && NAME.test(v);
}

/**
 * Returns the phone in E.164, or null.
 * pt: Brazilian area code + number (10-11 digits), optional 55 prefix.
 * en: US/NANP number (10 digits, optional leading 1), e.g. (212) 555-0100.
 * Either language: an international number starting with "+" and 8-15 digits.
 */
export function normalizePhone(value: string, locale: Locale): string | null {
  const raw = value.trim();
  let digits = raw.replace(/\D/g, "");
  if (locale === "pt" && !raw.startsWith("+")) {
    if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) digits = digits.slice(2);
    if ((digits.length !== 10 && digits.length !== 11) || digits.startsWith("0")) return null;
    return `+55${digits}`;
  }
  if (locale === "en" && !raw.startsWith("+")) {
    if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
    // NANP: area code and exchange cannot start with 0 or 1.
    if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(digits)) return null;
    return `+1${digits}`;
  }
  if (!raw.startsWith("+") || digits.length < 8 || digits.length > 15 || digits.startsWith("0")) return null;
  return `+${digits}`;
}

/** Shows a phone the way that language's users type it; numbers from other countries stay in E.164. */
export function formatPhone(e164: string, style: "br" | "us"): string {
  const d = e164.replace(/\D/g, "");
  if (style === "us" && d.startsWith("1") && d.length === 11) {
    return `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  }
  if (style === "br" && d.startsWith("55") && (d.length === 12 || d.length === 13)) {
    const n = d.slice(2);
    return n.length === 11
      ? `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`
      : `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  }
  return e164;
}

/** Brazilian CPF with check digits; returns "000.000.000-00" or null. */
export function normalizeCpf(value: string): string | null {
  const d = value.replace(/\D/g, "");
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return null;
  for (const n of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += Number(d[i]) * (n + 1 - i);
    if (((sum * 10) % 11) % 10 !== Number(d[n])) return null;
  }
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

export function ageOn(birth: string, today: string): number {
  const [by, bm, bd] = birth.split("-").map(Number) as [number, number, number];
  const [ty, tm, td] = today.split("-").map(Number) as [number, number, number];
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, "errors.tooLong")
    .transform((v) => v || null)
    .nullable()
    .optional()
    .transform((v) => v ?? null);

export function patientInput(locale: Locale, today: string) {
  return z.object({
    fullName: z.string().refine(isValidName, "errors.name").transform(normalizeName),
    phone: z.string().transform((v, ctx) => {
      const p = normalizePhone(v, locale);
      if (!p) ctx.addIssue({ code: "custom", message: locale === "pt" ? "errors.phoneBr" : "errors.phoneIntl" });
      return p ?? "";
    }),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .refine((v) => !v || (v.length <= 120 && EMAIL.test(v)), "errors.email")
      .transform((v) => v || null)
      .optional()
      .transform((v) => v ?? null),
    birthDate: z
      .string()
      .trim()
      .refine((v) => !v || (isIsoDate(v) && v <= today && ageOn(v, today) <= MAX_AGE), "errors.birthDate")
      .transform((v) => v || null)
      .optional()
      .transform((v) => v ?? null),
    taxId: z
      .string()
      .trim()
      .refine((v) => !v || normalizeCpf(v) !== null, "errors.cpf")
      .transform((v) => (v ? normalizeCpf(v) : null))
      .optional()
      .transform((v) => (locale === "pt" ? (v ?? null) : undefined)),
    notes: optionalText(1000),
  });
}

const amount = z.number().int().positive("errors.amount").max(MAX_AMOUNT_CENTS, "errors.amount");
const isoDate = z.string().refine(isIsoDate, "errors.date");

// Policy documents (Settings): the limits match the CHECK constraints of clinic_documents (migration 0008).
export const DOCUMENT_TITLE_MAX = 120;
export const DOCUMENT_BODY_MAX = 8_000;

export const documentInput = z.object({
  title: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s+/g, " "))
    .pipe(z.string().min(1, "errors.required").max(DOCUMENT_TITLE_MAX, "errors.tooLong"))
    .refine((v) => !v.includes("\0"), "errors.invalidText"),
  locale: z.enum(["en", "pt"], "errors.required"),
  body: z
    .string()
    .transform((v) => v.replace(/\r\n?/g, "\n").trim())
    .pipe(z.string().min(1, "errors.required").max(DOCUMENT_BODY_MAX, "errors.tooLong"))
    .refine((v) => !v.includes("\0"), "errors.invalidText"),
});

export const chargeInput = z.object({
  patientId: z.string().min(1),
  description: z.string().trim().min(1, "errors.required").max(200, "errors.tooLong"),
  amountCents: amount,
  dueDate: isoDate,
});

export const entryInput = z
  .object({
    type: z.enum(["income", "expense"]),
    date: isoDate,
    description: z.string().trim().min(1, "errors.required").max(200, "errors.tooLong"),
    category: z.string().trim().max(60, "errors.tooLong").default(""),
    amountCents: amount,
    paymentMethod: z.enum(PAYMENT_METHODS),
    patientId: z.string().min(1).nullable().default(null),
    chargeId: z.string().min(1).nullable().default(null),
  })
  .refine((e) => e.type === "income" || (e.patientId === null && e.chargeId === null), {
    message: "errors.expenseLinks",
    path: ["patientId"],
  });

export const MIN_PASSWORD = 8;
const COMMON_PASSWORDS = new Set([
  "12345678",
  "123456789",
  "1234567890",
  "password",
  "password1",
  "password123",
  "qwerty123",
  "abc12345",
  "abcd1234",
  "admin123",
  "clinic123",
  "letmein1",
  "iloveyou1",
  "senha123",
  "q1w2e3r4",
  "1q2w3e4r",
]);

/** Legacy strong-password rule: ≥8 chars, letters and digits, not common, not containing the email name. */
export function passwordProblem(password: string, email = ""): string | null {
  if (password.length < MIN_PASSWORD) return "errors.passwordShort";
  if (password.length > 128) return "errors.tooLong";
  if (!/\p{L}/u.test(password) || !/\d/.test(password)) return "errors.passwordMix";
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower) || new Set(lower).size <= 2) return "errors.passwordCommon";
  const local = email.split("@")[0]?.toLowerCase() ?? "";
  if (local.length >= 3 && lower.includes(local)) return "errors.passwordEmail";
  return null;
}

/** A payment reminder as edited or approved by a person (collection agent). */
export const REMINDER_MAX = 1000;
export const reminderInput = z.object({
  id: z.string().min(1).max(200),
  message: z
    .string()
    .trim()
    .min(1, "errors.required")
    .max(REMINDER_MAX, "errors.tooLong")
    .transform((m) => m.replace(/\r\n/g, "\n")),
});
