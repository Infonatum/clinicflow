import { Banknote, BarChart3, LayoutDashboard, LogOut, Settings, Users } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { logout } from "@/actions/auth";
import { AssistantLauncher } from "@/components/AssistantLauncher";
import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import { requireSession } from "@/lib/auth";
import { getClinic } from "@/server/data";

export const dynamic = "force-dynamic";

const NAV = [
  { href: "/dashboard", key: "dashboard", icon: LayoutDashboard },
  { href: "/patients", key: "patients", icon: Users },
  { href: "/cash", key: "cash", icon: Banknote },
  { href: "/reports", key: "reports", icon: BarChart3 },
] as const;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const clinic = await getClinic(session.clinicId);
  const t = await getTranslations();
  return (
    <div className="min-h-screen md:flex">
      <aside className="no-print border-b border-zinc-200 bg-white md:sticky md:top-0 md:h-screen md:w-60 md:border-b-0 md:border-r">
        <div className="flex items-center justify-between px-5 py-4 md:block">
          <Link href="/dashboard" className="text-lg font-extrabold text-brand-800">
            ClinicFlow
          </Link>
          <p className="truncate text-xs text-zinc-500 md:mt-1">{clinic.name}</p>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:overflow-visible">
          {NAV.map(({ href, key, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-brand-50 hover:text-brand-800"
            >
              <Icon className="size-4" aria-hidden /> {t(`nav.${key}`)}
            </Link>
          ))}
        </nav>
        <div className="hidden space-y-3 px-5 py-4 md:absolute md:bottom-0 md:block">
          <LocaleSwitcher />
          <Link href="/settings" className="btn-ghost px-0 text-zinc-500">
            <Settings className="size-4" aria-hidden /> {t("nav.settings")}
          </Link>
          <form action={logout}>
            <button type="submit" className="btn-ghost px-0 text-zinc-500">
              <LogOut className="size-4" aria-hidden /> {t("app.logout")}
            </button>
          </form>
        </div>
      </aside>
      <div className="flex-1">
        {clinic.isDemo && (
          <div className="no-print bg-amber-50 px-6 py-2 text-center text-xs font-medium text-amber-900">
            {t("app.demoBanner")}
          </div>
        )}
        <div className="no-print flex justify-end gap-3 px-6 pt-3 md:hidden">
          <LocaleSwitcher />
          <Link href="/settings" className="btn-ghost px-2" aria-label={t("nav.settings")}>
            <Settings className="size-4" aria-hidden />
          </Link>
          <form action={logout}>
            <button type="submit" className="btn-ghost">
              {t("app.logout")}
            </button>
          </form>
        </div>
        <main className="mx-auto max-w-6xl px-4 pt-6 pb-24 md:px-8 md:pt-8">{children}</main>
      </div>
      <AssistantLauncher />
    </div>
  );
}
