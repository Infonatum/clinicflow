"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useRef } from "react";
import { changePassword } from "@/actions/auth";
import { FieldError } from "./ui";

const FIELDS = [
  { name: "currentPassword", label: "settings.currentPassword", autoComplete: "current-password" },
  { name: "newPassword", label: "settings.newPassword", autoComplete: "new-password" },
  { name: "confirmPassword", label: "settings.confirmPassword", autoComplete: "new-password" },
] as const;

export function ChangePasswordForm({ disabled }: { disabled: boolean }) {
  const t = useTranslations();
  const [state, action, pending] = useActionState(changePassword, null);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) formRef.current?.reset();
  }, [state]);
  return (
    <form ref={formRef} action={action} className="space-y-3">
      <h2 className="font-bold">{t("settings.changePassword")}</h2>
      {disabled && <p className="text-sm text-zinc-500">{t("settings.demoPassword")}</p>}
      {FIELDS.map((f) => (
        <div key={f.name}>
          <label className="label" htmlFor={f.name}>
            {t(f.label)}
          </label>
          <input
            className="input max-w-md"
            id={f.name}
            name={f.name}
            type="password"
            autoComplete={f.autoComplete}
            maxLength={128}
            required
            disabled={disabled}
          />
          {f.name === "newPassword" && <p className="mt-1 text-xs text-zinc-500">{t("auth.passwordHint")}</p>}
          <FieldError message={state?.fieldErrors?.[f.name] ? t(state.fieldErrors[f.name] as never) : undefined} />
        </div>
      ))}
      {state?.error && <p className="text-sm text-red-600">{t(state.error as never)}</p>}
      {state?.ok && <p className="text-sm text-emerald-700">{t("settings.passwordChanged")}</p>}
      <button type="submit" className="btn-primary" disabled={pending || disabled}>
        {t("settings.changePassword")}
      </button>
    </form>
  );
}
