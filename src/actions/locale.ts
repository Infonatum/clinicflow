"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { auth } from "@/lib/auth";
import { isLocale, LOCALE_COOKIE } from "@/lib/locale";
import { clientIp } from "@/server/client-ip";
import { createSandbox, deleteSandbox, sandboxLocaleOf } from "@/server/demo-sandbox";
import { hit, LIMITS } from "@/server/rate-limit";

export async function setLocale(value: string) {
  if (!isLocale(value)) return;
  (await cookies()).set(LOCALE_COOKIE, value, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
  });
  await switchDemoClinic(value);
  revalidatePath("/", "layout");
}

/**
 * Inside the demo, each language has its own clinic: changing the language replaces the visitor's
 * sandbox with a fresh one in that language. When the demo limit is reached the visitor stays put.
 */
async function switchDemoClinic(locale: "en" | "pt") {
  const h = await headers();
  const session = await auth.api.getSession({ headers: h });
  const current = sandboxLocaleOf(session?.user.email);
  if (!session || !current || current === locale) return;
  if (!(await hit(["demo-ip", clientIp(h)], LIMITS.demoPerIp))) return;
  try {
    const next = await createSandbox(locale);
    await auth.api.signOut({ headers: h }).catch(() => undefined);
    await auth.api.signInEmail({ body: { email: next.email, password: next.password }, headers: h });
    const oldClinic = (session.user as { clinicId?: string }).clinicId;
    if (oldClinic) await deleteSandbox(oldClinic);
  } catch {
    // Keep the current sandbox if a new one cannot be made.
  }
}
