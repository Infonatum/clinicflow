import { redirect } from "next/navigation";
import { isIsoDate } from "@/lib/dates";

/** The daily summary now lives under Reports → Daily; keep old links working. */
export default async function CashPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const { date } = await searchParams;
  redirect(date && isIsoDate(date) ? `/reports?period=day&date=${date}` : "/reports?period=day");
}
