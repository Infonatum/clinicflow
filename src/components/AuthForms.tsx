"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useActionState, useState } from "react";
import { login, loginDemo, signup } from "@/actions/auth";
import type { ActionResult } from "@/actions/result";
import { CaptchaPlaceholder, TurnstileWidget } from "./Captcha";
import { Panel } from "./Panel";
import { FieldError } from "./ui";

function useT() {
  const t = useTranslations();
  return (key?: string) => (key ? t(key as never) : undefined);
}

export function DemoButton({
  label,
  className = "btn-primary px-6 py-3 text-base",
}: {
  label: string;
  className?: string;
}) {
  const tr = useT();
  const [state, action, pending] = useActionState<ActionResult>(loginDemo, null);
  return (
    <form action={action}>
      <button type="submit" className={className} disabled={pending}>
        {label}
      </button>
      {state?.error && <p className="mt-2 text-sm text-red-600">{tr(state.error)}</p>}
    </form>
  );
}

/**
 * In a demo-only deployment the login and sign-up forms are placeholders: submitting one sends nothing
 * to the server, clears the password and explains why, with a way into the visitor's own demo clinic.
 */
function useDemoOnly(demoOnly: boolean) {
  const [open, setOpen] = useState(false);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    if (!demoOnly) return;
    e.preventDefault();
    const pw = e.currentTarget.elements.namedItem("password");
    if (pw instanceof HTMLInputElement) pw.value = "";
    setOpen(true);
  };
  return { open, close: () => setOpen(false), onSubmit };
}

function DemoOnlyDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations("auth");
  const tl = useTranslations("landing");
  return (
    <Panel title={t("demoOnlyTitle")} open={open} onClose={onClose}>
      <div className="space-y-3 text-sm text-zinc-700">
        <p>{t("demoOnlyBody")}</p>
        <p>{t("demoOnlyBody2")}</p>
      </div>
      <div className="mt-5 flex flex-wrap items-start justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onClose}>
          {t("demoOnlyClose")}
        </button>
        <DemoButton label={t("demoOnlyEnter")} className="btn-primary" />
      </div>
      <p className="mt-3 text-right text-xs text-zinc-500">{tl("noSignup")}</p>
    </Panel>
  );
}

export function LoginForm({ demoOnly = false }: { demoOnly?: boolean }) {
  const t = useTranslations("auth");
  const tr = useT();
  const [state, action, pending] = useActionState(login, null);
  const demo = useDemoOnly(demoOnly);
  return (
    <>
      <form action={action} onSubmit={demo.onSubmit} className="space-y-4">
        <div>
          <label className="label" htmlFor="email">
            {t("email")}
          </label>
          <input className="input" id="email" name="email" type="email" autoComplete="email" required maxLength={254} />
        </div>
        <div>
          <label className="label" htmlFor="password">
            {t("password")}
          </label>
          <input
            className="input"
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            maxLength={128}
          />
        </div>
        {state?.error && (
          <p className="text-sm text-red-600" role="alert">
            {tr(state.error)}
          </p>
        )}
        <button type="submit" className="btn-primary w-full" disabled={pending}>
          {t("submitLogin")}
        </button>
      </form>
      <DemoOnlyDialog open={demo.open} onClose={demo.close} />
    </>
  );
}

export function SignupForm({
  demoOnly = false,
  captcha,
}: {
  demoOnly?: boolean;
  /** Turnstile site key and the page's CSP nonce; absent when no captcha is configured. */
  captcha?: { siteKey: string; nonce: string } | undefined;
}) {
  const t = useTranslations("auth");
  const tr = useT();
  const [state, action, pending] = useActionState(signup, null);
  const demo = useDemoOnly(demoOnly);
  const fe = state?.fieldErrors ?? {};
  return (
    <>
      <form action={action} onSubmit={demo.onSubmit} className="space-y-4">
        <div>
          <label className="label" htmlFor="name">
            {t("name")}
          </label>
          <input className="input" id="name" name="name" required maxLength={120} autoComplete="organization" />
          <FieldError message={tr(fe.name)} />
        </div>
        <div>
          <label className="label" htmlFor="email">
            {t("email")}
          </label>
          <input className="input" id="email" name="email" type="email" required maxLength={254} autoComplete="email" />
          <FieldError message={tr(fe.email)} />
        </div>
        <div>
          <label className="label" htmlFor="password">
            {t("password")}
          </label>
          <input
            className="input"
            id="password"
            name="password"
            type="password"
            required
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
          />
          <p className="mt-1 text-xs text-zinc-500">{t("passwordHint")}</p>
          <FieldError message={tr(fe.password)} />
        </div>
        {demoOnly ? (
          <CaptchaPlaceholder />
        ) : (
          captcha && <TurnstileWidget siteKey={captcha.siteKey} nonce={captcha.nonce} resetKey={state} />
        )}
        {state?.error && (
          <p className="text-sm text-red-600" role="alert">
            {tr(state.error)}
          </p>
        )}
        <button type="submit" className="btn-primary w-full" disabled={pending}>
          {t("submitSignup")}
        </button>
      </form>
      <DemoOnlyDialog open={demo.open} onClose={demo.close} />
    </>
  );
}
