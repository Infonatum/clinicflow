"use server";

import { redirect } from "next/navigation";
import { todayIn } from "@/lib/dates";
import { settingsFor } from "@/lib/locale";
import { parseMockSessionId, paymentsMode } from "@/lib/mock-checkout";
import { getChargeByCheckoutSession, recordStripePayment } from "@/server/data";
import { hit, LIMITS } from "@/server/rate-limit";

/**
 * Pays a simulated checkout (mock mode only). It does what the Stripe webhook does for
 * `checkout.session.completed`: records one online payment, deduplicated by session id, that settles the charge.
 * No money moves: there is no payment processor behind it.
 */
export async function payMockCheckout(sessionId: string): Promise<void> {
  const parsed = typeof sessionId === "string" ? parseMockSessionId(sessionId) : null;
  if (paymentsMode() !== "mock" || !parsed) redirect("/pay/cancelled");
  const back = `/pay/mock/${sessionId}`;
  const found = await getChargeByCheckoutSession(sessionId);
  if (found?.status !== "open") redirect(back);
  // Public entry point: cap simulated payments per clinic, like payment links.
  if (!(await hit(["mock-checkout", found.clinicId], LIMITS.mockCheckoutsPerClinic))) redirect(`${back}?error=tooMany`);
  await recordStripePayment({
    eventId: sessionId,
    clinicId: found.clinicId,
    chargeId: found.chargeId,
    amountCents: parsed.amountCents,
    date: todayIn(settingsFor(parsed.locale).timeZone),
  });
  redirect("/pay/thanks");
}
