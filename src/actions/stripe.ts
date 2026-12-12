"use server";

import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { z } from "zod";
import { db, schema } from "@/db";
import { currentLocale } from "@/i18n/server";
import { requireSession } from "@/lib/auth";
import { settingsFor } from "@/lib/locale";
import { siteUrl } from "@/lib/site-url";
import { stripe } from "@/lib/stripe";
import { getCharge, getClinic } from "@/server/data";
import { hit, LIMITS } from "@/server/rate-limit";

export type LinkResult = { ok: true; url: string } | { ok: false; error: string };

async function baseUrl() {
  const env = siteUrl();
  if (env) return env;
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
}

/** Creates a Stripe Checkout Session (test mode) for the remaining amount of a charge. */
export async function createPaymentLink(chargeId: string): Promise<LinkResult> {
  const { clinicId } = await requireSession();
  const s = stripe();
  if (!s) return { ok: false, error: "charges.stripeUnavailable" };
  // Each link is a Stripe API call: cap them per clinic.
  if (!(await hit(["payment-link", clinicId], LIMITS.paymentLinksPerClinic)))
    return { ok: false, error: "errors.tooMany" };
  const charge = await getCharge(clinicId, z.string().min(1).parse(chargeId));
  if (charge.status !== "open" || charge.remainingCents <= 0) return { ok: false, error: "errors.chargeCancelled" };
  const locale = await currentLocale();
  const clinic = await getClinic(clinicId);
  const url = await baseUrl();
  const session = await s.checkout.sessions.create(
    {
      mode: "payment",
      locale: locale === "pt" ? "pt-BR" : "en",
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: settingsFor(locale).currency.toLowerCase(),
            unit_amount: charge.remainingCents,
            product_data: { name: `${clinic.name}: ${charge.description}`.slice(0, 250) },
          },
        },
      ],
      metadata: { clinic_id: clinicId, charge_id: charge.id, locale },
      payment_intent_data: { metadata: { clinic_id: clinicId, charge_id: charge.id } },
      success_url: `${url}/pay/thanks`,
      cancel_url: `${url}/pay/cancelled`,
      expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 24,
    },
    { idempotencyKey: `charge-${charge.id}-${charge.remainingCents}-${new Date().toISOString().slice(0, 13)}` },
  );
  await db
    .update(schema.charges)
    .set({ stripeCheckoutSessionId: session.id })
    .where(and(eq(schema.charges.id, charge.id), eq(schema.charges.clinicId, clinicId)));
  if (!session.url) return { ok: false, error: "errors.generic" };
  return { ok: true, url: session.url };
}
