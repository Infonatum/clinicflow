"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { saveSettings } from "@/actions/domain";
import { FieldError } from "./ui";

export function SettingsForm({ name, disabled }: { name: string; disabled: boolean }) {
  const t = useTranslations();
  const [state, action, pending] = useActionState(saveSettings, null);
  return (
    <form action={action} className="space-y-3">
      <div>
        <label className="label" htmlFor="name">
          {t("settings.clinicName")}
        </label>
        <input
          className="input max-w-md"
          id="name"
          name="name"
          defaultValue={name}
          maxLength={120}
          disabled={disabled}
          required
        />
        <FieldError message={state?.fieldErrors?.name ? t(state.fieldErrors.name as never) : undefined} />
      </div>
      {state?.error && <p className="text-sm text-red-600">{t(state.error as never)}</p>}
      {state?.ok && <p className="text-sm text-emerald-700">{t("common.saved")}</p>}
      <button type="submit" className="btn-primary" disabled={pending || disabled}>
        {t("common.save")}
      </button>
    </form>
  );
}
