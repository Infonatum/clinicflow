"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { auth } from "@/lib/auth";
import { DEMO_ACCOUNTS, demoLocaleOf } from "@/lib/demo";
import { isLocale, LOCALE_COOKIE } from "@/lib/locale";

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

/** Inside the demo, each language has its own clinic: changing the language moves to that clinic's demo account. */
async function switchDemoClinic(locale: "en" | "pt") {
  const password = process.env.DEMO_USER_PASSWORD;
  if (!password) return;
  const h = await headers();
  const session = await auth.api.getSession({ headers: h });
  const current = demoLocaleOf(session?.user.email);
  if (!current || current === locale) return;
  await auth.api.signOut({ headers: h }).catch(() => undefined);
  await auth.api
    .signInEmail({ body: { email: DEMO_ACCOUNTS[locale].email, password }, headers: h })
    .catch(() => undefined);
}
