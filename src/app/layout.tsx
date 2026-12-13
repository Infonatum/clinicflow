import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";
import { NativeValidation } from "@/components/NativeValidation";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "ClinicFlow", template: "%s · ClinicFlow" },
  description: "Patients, payments and cash flow for small clinics, with an AI assistant that shows its work.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale === "pt" ? "pt-BR" : "en"}>
      <body className="min-h-screen bg-zinc-50 font-sans text-zinc-900 antialiased">
        <NextIntlClientProvider>
          <NativeValidation />
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
