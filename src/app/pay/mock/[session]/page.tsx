import { notFound } from "next/navigation";
import { createTranslator } from "next-intl";
import { payMockCheckout } from "@/actions/mock-checkout";
import { parseMockSessionId, paymentsMode } from "@/lib/mock-checkout";
import { formatMoney } from "@/lib/money";
import { getChargeByCheckoutSession } from "@/server/data";

export const dynamic = "force-dynamic";

/** Simulated checkout for mock mode: stands in for the Stripe Checkout page when no Stripe key is set. */
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ session: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { session } = await params;
  const parsed = parseMockSessionId(session);
  if (paymentsMode() !== "mock" || !parsed) notFound();
  const { locale, amountCents } = parsed;
  // The payer is usually not signed in, so the language comes from the link, not the cookie.
  const messages = (await import(`../../../../../messages/${locale}.json`)).default;
  const t = createTranslator({ locale, messages, namespace: "mockCheckout" });
  const found = await getChargeByCheckoutSession(session);
  const { error } = await searchParams;

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
      <div className="card space-y-4">
        <p className="rounded-md bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">{t("banner")}</p>
        {!found ? (
          <p className="text-sm text-zinc-600">{t("expired")}</p>
        ) : found.status !== "open" ? (
          <p className="text-sm text-zinc-600">{found.status === "paid" ? t("alreadyPaid") : t("expired")}</p>
        ) : (
          <>
            <div>
              <p className="text-sm text-zinc-500">{found.clinicName}</p>
              <p className="font-semibold text-zinc-800">{found.description}</p>
              <p className="mt-2 text-3xl font-bold tabular-nums">{formatMoney(amountCents, locale)}</p>
            </div>
            <form action={payMockCheckout.bind(null, session)}>
              <button type="submit" className="btn-primary w-full justify-center">
                {t("pay", { amount: formatMoney(amountCents, locale) })}
              </button>
            </form>
            {error === "tooMany" && <p className="text-sm text-red-600">{t("tooMany")}</p>}
            <p className="text-xs text-zinc-500">{t("note")}</p>
          </>
        )}
      </div>
    </div>
  );
}
