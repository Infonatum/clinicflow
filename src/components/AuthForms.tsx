"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { login, loginDemo, signup } from "@/actions/auth";
import type { ActionResult } from "@/actions/result";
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

export function LoginForm() {
  const t = useTranslations("auth");
  const tr = useT();
  const [state, action, pending] = useActionState(login, null);
  return (
    <form action={action} className="space-y-4">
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
  );
}

export function SignupForm() {
  const t = useTranslations("auth");
  const tr = useT();
  const [state, action, pending] = useActionState(signup, null);
  const fe = state?.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4">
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
      {state?.error && (
        <p className="text-sm text-red-600" role="alert">
          {tr(state.error)}
        </p>
      )}
      <button type="submit" className="btn-primary w-full" disabled={pending}>
        {t("submitSignup")}
      </button>
    </form>
  );
}
