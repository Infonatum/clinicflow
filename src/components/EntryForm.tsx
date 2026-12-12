"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useState } from "react";
import { saveEntry } from "@/actions/domain";
import { useFormat } from "./format";
import { FieldError } from "./ui";

export type EntryFormValue = {
  id?: string;
  type: "income" | "expense";
  date: string;
  description: string;
  category: string;
  amountCents?: number;
  paymentMethod?: "card" | "cash" | "pix";
  patientId?: string | null;
  chargeId?: string | null;
};
export type Option = { id: string; label: string; patientId?: string; remainingCents?: number };

export function EntryForm({
  value,
  categories,
  patients,
  charges,
  onDone,
}: {
  value: EntryFormValue;
  categories: { income: string[]; expense: string[] };
  patients: Option[];
  charges: Option[];
  onDone: () => void;
}) {
  const t = useTranslations();
  const f = useFormat();
  const [state, action, pending] = useActionState(saveEntry, null);
  const [chargeId, setChargeId] = useState(value.chargeId ?? "");
  const [amount, setAmount] = useState(value.amountCents ? f.amountInput(value.amountCents) : "");
  const [patientId, setPatientId] = useState(value.patientId ?? "");
  const fe = state?.fieldErrors ?? {};
  const err = (k: string) => (fe[k] ? t(fe[k] as never) : undefined);
  const income = value.type === "income";
  const methods = (["card", "cash", "pix"] as const).filter(
    (m) => m !== "pix" || f.settings.showPix || value.paymentMethod === "pix",
  );
  const charge = charges.find((c) => c.id === chargeId);

  useEffect(() => {
    if (state?.ok) onDone();
  }, [state, onDone]);

  return (
    <form action={action} className="grid gap-4 md:grid-cols-2">
      {value.id && <input type="hidden" name="id" value={value.id} />}
      <input type="hidden" name="type" value={value.type} />
      {income && (
        <>
          <div>
            <label className="label" htmlFor="patientId">
              {t("common.patient")}
            </label>
            <select
              className="input"
              id="patientId"
              name="patientId"
              value={charge?.patientId ?? patientId}
              disabled={!!charge}
              onChange={(e) => setPatientId(e.target.value)}
            >
              <option value="">{t("common.noPatient")}</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            {charge && <input type="hidden" name="patientId" value={charge.patientId} />}
          </div>
          <div>
            <label className="label" htmlFor="chargeId">
              {t("cash.linkCharge")}
            </label>
            <select
              className="input"
              id="chargeId"
              name="chargeId"
              value={chargeId}
              onChange={(e) => {
                setChargeId(e.target.value);
                const c = charges.find((x) => x.id === e.target.value);
                if (c?.remainingCents) setAmount(f.amountInput(c.remainingCents));
              }}
            >
              <option value="">{t("cash.noCharge")}</option>
              {charges
                .filter((c) => !patientId || c.patientId === patientId || c.id === chargeId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
            </select>
          </div>
        </>
      )}
      <div>
        <label className="label" htmlFor="amount">
          {t("common.amount")} ({f.settings.currency})
        </label>
        <input
          className="input tabular-nums"
          id="amount"
          name="amount"
          inputMode="decimal"
          required
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder={f.locale === "pt" ? "0,00" : "0.00"}
        />
        <FieldError message={err("amountCents")} />
      </div>
      <div>
        <label className="label" htmlFor="paymentMethod">
          {t("common.method")}
        </label>
        <select
          className="input"
          id="paymentMethod"
          name="paymentMethod"
          defaultValue={value.paymentMethod ?? "card"}
          required
        >
          {methods.map((m) => (
            <option key={m} value={m}>
              {t(`methods.${m === "pix" && !f.settings.showPix ? "pixForeign" : m}`)}
            </option>
          ))}
        </select>
        <FieldError message={err("paymentMethod")} />
      </div>
      <div>
        <label className="label" htmlFor="description">
          {t("common.description")}
        </label>
        <input
          className="input"
          id="description"
          name="description"
          required
          maxLength={200}
          defaultValue={value.description}
        />
        <FieldError message={err("description")} />
      </div>
      <div>
        <label className="label" htmlFor="category">
          {t("common.category")}
        </label>
        <input
          className="input"
          id="category"
          name="category"
          list={`cats-${value.type}`}
          maxLength={60}
          defaultValue={value.category}
        />
        <datalist id={`cats-${value.type}`}>
          {categories[value.type].map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </div>
      <div>
        <label className="label" htmlFor="date">
          {t("common.date")}
        </label>
        <input className="input" id="date" name="date" type="date" required defaultValue={value.date} />
        <FieldError message={err("date")} />
      </div>
      {state?.error && (
        <p className="text-sm text-red-600 md:col-span-2" role="alert">
          {t(state.error as never)}
        </p>
      )}
      {err("patientId") && <p className="text-sm text-red-600 md:col-span-2">{err("patientId")}</p>}
      <div className="flex gap-2 md:col-span-2">
        <button type="submit" className="btn-primary" disabled={pending}>
          {t("common.save")}
        </button>
        <button type="button" className="btn-ghost" onClick={onDone}>
          {t("common.cancel")}
        </button>
      </div>
    </form>
  );
}
