"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { savePatient } from "@/actions/domain";
import type { Patient } from "@/db/schema";
import { formatPhone } from "@/lib/validation";
import { useFormat } from "./format";
import { FieldError } from "./ui";

export function PatientForm({ patient }: { patient?: Patient }) {
  const t = useTranslations();
  const { settings } = useFormat();
  const [state, action, pending] = useActionState(savePatient, null);
  const fe = state?.fieldErrors ?? {};
  const err = (k: string) => (fe[k] ? t(fe[k] as never) : undefined);
  const phone = patient ? (settings.phone === "br" ? formatPhone(patient.phone) : patient.phone) : "";
  return (
    <form action={action} className="card grid gap-4 md:grid-cols-2">
      {patient && <input type="hidden" name="id" value={patient.id} />}
      <div className="md:col-span-2">
        <label className="label" htmlFor="fullName">
          {t("patients.fullName")}
        </label>
        <input
          className="input"
          id="fullName"
          name="fullName"
          defaultValue={patient?.fullName}
          required
          maxLength={150}
        />
        <FieldError message={err("fullName")} />
      </div>
      <div>
        <label className="label" htmlFor="phone">
          {t("patients.phone")}
        </label>
        <input
          className="input"
          id="phone"
          name="phone"
          type="tel"
          defaultValue={phone}
          required
          maxLength={25}
          placeholder={settings.phone === "br" ? "(11) 99999-9999" : "+1 212 555 0100"}
        />
        <p className="mt-1 text-xs text-zinc-500">{t("patients.phoneHint")}</p>
        <FieldError message={err("phone")} />
      </div>
      <div>
        <label className="label" htmlFor="email">
          {t("patients.email")} <span className="text-zinc-400">({t("common.optional")})</span>
        </label>
        <input
          className="input"
          id="email"
          name="email"
          type="email"
          defaultValue={patient?.email ?? ""}
          maxLength={120}
        />
        <FieldError message={err("email")} />
      </div>
      <div>
        <label className="label" htmlFor="birthDate">
          {t("patients.birthDate")} <span className="text-zinc-400">({t("common.optional")})</span>
        </label>
        <input className="input" id="birthDate" name="birthDate" type="date" defaultValue={patient?.birthDate ?? ""} />
        <FieldError message={err("birthDate")} />
      </div>
      {settings.showTaxId && (
        <div>
          <label className="label" htmlFor="taxId">
            {t("patients.taxId")} <span className="text-zinc-400">({t("common.optional")})</span>
          </label>
          <input
            className="input"
            id="taxId"
            name="taxId"
            defaultValue={patient?.taxId ?? ""}
            maxLength={14}
            inputMode="numeric"
            placeholder="000.000.000-00"
          />
          <FieldError message={err("taxId")} />
        </div>
      )}
      <div className="md:col-span-2">
        <label className="label" htmlFor="notes">
          {t("patients.notes")} <span className="text-zinc-400">({t("common.optional")})</span>
        </label>
        <textarea
          className="input"
          id="notes"
          name="notes"
          rows={3}
          maxLength={1000}
          defaultValue={patient?.notes ?? ""}
        />
        <p className="mt-1 text-xs text-zinc-500">{t("patients.notesHint")}</p>
        <FieldError message={err("notes")} />
      </div>
      {state?.error && (
        <p className="text-sm text-red-600 md:col-span-2" role="alert">
          {t(state.error as never)}
        </p>
      )}
      <div className="flex gap-2 md:col-span-2">
        <button type="submit" className="btn-primary" disabled={pending}>
          {t("common.save")}
        </button>
      </div>
    </form>
  );
}
