import { randomBytes } from "node:crypto";
import { isLocale, type Locale } from "./locale";

/**
 * Online payments run against Stripe (test mode) when STRIPE_SECRET_KEY is set. Without a key they run
 * in mock mode: payment links open a simulated checkout inside the app, and paying it settles the
 * charge through the same code path as the Stripe webhook. STRIPE_MOCK=false turns the mock off.
 * A real key always wins: mock mode can never be active next to it.
 */
export type PaymentsMode = "stripe" | "mock" | "off";

export function paymentsMode(env: Record<string, string | undefined> = process.env): PaymentsMode {
  if (env.STRIPE_SECRET_KEY) return "stripe";
  return env.STRIPE_MOCK === "false" ? "off" : "mock";
}

// cs_mock_<locale>_<amount cents>_<128 random bits>. The random part makes the id a capability:
// like a real Checkout link, only someone who was given the URL can open it.
const MOCK_ID = /^cs_mock_(en|pt)_([1-9]\d{0,8})_([0-9a-f]{32})$/;

export function newMockSessionId(locale: Locale, amountCents: number): string {
  if (!Number.isInteger(amountCents) || amountCents <= 0 || amountCents > 999_999_999)
    throw new Error("invalid amount");
  return `cs_mock_${locale}_${amountCents}_${randomBytes(16).toString("hex")}`;
}

export function parseMockSessionId(id: string): { locale: Locale; amountCents: number } | null {
  const m = MOCK_ID.exec(id);
  if (!m || !isLocale(m[1])) return null;
  return { locale: m[1], amountCents: Number(m[2]) };
}
