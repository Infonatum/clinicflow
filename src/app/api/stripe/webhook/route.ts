import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { todayIn } from "@/lib/dates";
import { isLocale, settingsFor } from "@/lib/locale";
import { stripe } from "@/lib/stripe";
import { recordStripePayment } from "@/server/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const s = stripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const signature = req.headers.get("stripe-signature");
  if (!s || !secret || !signature) return NextResponse.json({ error: "not configured" }, { status: 400 });

  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = s.webhooks.constructEvent(body, signature, secret);
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }
  if (event.livemode) return NextResponse.json({ error: "live mode not accepted" }, { status: 400 });

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const session = event.data.object;
    if (session.payment_status !== "paid") return NextResponse.json({ received: true });
    const clinicId = session.metadata?.clinic_id;
    const chargeId = session.metadata?.charge_id;
    const locale = session.metadata?.locale;
    if (!clinicId || !chargeId || session.amount_total == null) return NextResponse.json({ received: true });
    const tz = settingsFor(isLocale(locale) ? locale : "en").timeZone;
    const result = await recordStripePayment({
      eventId: session.id, // dedupe per Checkout Session, not per event
      clinicId,
      chargeId,
      amountCents: session.amount_total,
      date: todayIn(tz, new Date(event.created * 1000)),
    });
    return NextResponse.json({ received: true, result });
  }
  return NextResponse.json({ received: true });
}
