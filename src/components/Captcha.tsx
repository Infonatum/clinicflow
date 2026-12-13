"use client";

import { ShieldCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { TURNSTILE_SCRIPT } from "@/lib/captcha";

type Turnstile = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

let loading: Promise<Turnstile> | undefined;

/** Loads Turnstile's script once, with the page's CSP nonce (Turnstile passes it on to its own resources). */
function loadTurnstile(nonce: string): Promise<Turnstile> {
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = TURNSTILE_SCRIPT;
    s.async = true;
    s.nonce = nonce;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile")));
    s.onerror = () => {
      loading = undefined;
      reject(new Error("turnstile"));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/**
 * Cloudflare Turnstile widget. Rendered inside a form, it adds the `cf-turnstile-response` field that
 * the sign-up action verifies server side. `resetKey` changes after each submission, because a token
 * is single-use.
 */
export function TurnstileWidget({ siteKey, nonce, resetKey }: { siteKey: string; nonce: string; resetKey: unknown }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useRef<string | undefined>(undefined);
  const locale = useLocale();
  const t = useTranslations("auth");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadTurnstile(nonce)
      .then((ts) => {
        if (cancelled || !ref.current || id.current) return;
        id.current = ts.render(ref.current, {
          sitekey: siteKey,
          theme: "light",
          language: locale === "pt" ? "pt-BR" : "en",
        });
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      if (id.current) window.turnstile?.remove(id.current);
      id.current = undefined;
    };
  }, [siteKey, nonce, locale]);

  useEffect(() => {
    if (resetKey && id.current) window.turnstile?.reset(id.current);
  }, [resetKey]);

  return (
    <div>
      <div ref={ref} />
      {failed && <p className="mt-1 text-xs text-red-600">{t("captchaUnavailable")}</p>}
    </div>
  );
}

/**
 * Stand-in for the captcha in a demo-only deployment: it looks like a human check but runs none,
 * and a click explains that the real one (Turnstile) only runs where sign-up is open.
 */
export function CaptchaPlaceholder() {
  const t = useTranslations("auth");
  const [shown, setShown] = useState(false);
  return (
    <div>
      <button
        type="button"
        onClick={() => setShown(true)}
        aria-describedby="captcha-note"
        className="flex w-full items-center gap-3 rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2.5 text-left text-sm text-zinc-700 hover:bg-zinc-100"
      >
        <span className="grid size-5 place-items-center rounded border border-zinc-400 bg-white" aria-hidden />
        <span className="flex-1">{t("captchaLabel")}</span>
        <ShieldCheck className="size-5 text-brand-700" aria-hidden />
      </button>
      <p id="captcha-note" className="mt-1 text-xs text-zinc-500" aria-live="polite">
        {shown ? t("captchaDemoNote") : ""}
      </p>
    </div>
  );
}
