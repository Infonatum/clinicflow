import "server-only";
import Stripe from "stripe";

let client: Stripe | null = null;

export function stripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  // Safety net: this portfolio app must only ever use Stripe test mode.
  if (!key.startsWith("sk_test_") && !key.startsWith("rk_test_"))
    throw new Error("Only Stripe test-mode keys are allowed");
  client ??= new Stripe(key, { maxNetworkRetries: 2, timeout: 15_000 });
  return client;
}
