"use client";

import { Copy, Link2, Plus, XCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useActionState, useCallback, useEffect, useState, useTransition } from "react";
import { cancelCharge, saveCharge } from "@/actions/domain";
import { createPaymentLink } from "@/actions/stripe";
import { EntryForm, type EntryFormValue, type Option } from "./EntryForm";
import { Panel } from "./Panel";
import { FieldError } from "./ui";

export function NewChargeButton({
  patients,
  defaultPatientId,
  today,
}: {
  patients: Option[];
  defaultPatientId?: string;
  today: string;
}) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(saveCharge, null);
  const fe = state?.fieldErrors ?? {};
  const err = (k: string) => (fe[k] ? t(fe[k] as never) : undefined);
  useEffect(() => {
    if (state?.ok) setOpen(false);
  }, [state]);
  return (
    <>
      <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
        <Plus className="size-4" aria-hidden /> {t("charges.new")}
      </button>
      <Panel open={open} onClose={() => setOpen(false)} title={t("charges.new")}>
        <form action={action} className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <label className="label" htmlFor="c-patient">
              {t("common.patient")}
            </label>
            <select className="input" id="c-patient" name="patientId" required defaultValue={defaultPatientId ?? ""}>
              <option value="" disabled>
                —
              </option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <FieldError message={err("patientId")} />
          </div>
          <div className="md:col-span-2">
            <label className="label" htmlFor="c-desc">
              {t("common.description")}
            </label>
            <input className="input" id="c-desc" name="description" required maxLength={200} />
            <FieldError message={err("description")} />
          </div>
          <div>
            <label className="label" htmlFor="c-amount">
              {t("common.amount")}
            </label>
            <input className="input" id="c-amount" name="amount" required inputMode="decimal" />
            <FieldError message={err("amountCents")} />
          </div>
          <div>
            <label className="label" htmlFor="c-due">
              {t("charges.dueDate")}
            </label>
            <input className="input" id="c-due" name="dueDate" type="date" required defaultValue={today} />
            <FieldError message={err("dueDate")} />
          </div>
          {state?.error && (
            <p className="text-sm text-red-600 md:col-span-2" role="alert">
              {t(state.error as never)}
            </p>
          )}
          <div className="md:col-span-2">
            <button type="submit" className="btn-primary" disabled={pending}>
              {t("common.save")}
            </button>
          </div>
        </form>
      </Panel>
    </>
  );
}

export function RecordPaymentButton({
  value,
  label,
  categories,
  patients,
  charges,
}: {
  value: EntryFormValue;
  label: string;
  categories: { income: string[]; expense: string[] };
  patients: Option[];
  charges: Option[];
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        {label}
      </button>
      <Panel open={open} onClose={close} title={label}>
        <EntryForm value={value} categories={categories} patients={patients} charges={charges} onDone={close} />
      </Panel>
    </>
  );
}

export function PaymentLinkButton({ chargeId }: { chargeId: string }) {
  const t = useTranslations();
  const [pending, start] = useTransition();
  const [url, setUrl] = useState<string | null>(null);
  const [mock, setMock] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <button
        type="button"
        className="btn-ghost px-2 text-brand-700"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await createPaymentLink(chargeId);
            if (r.ok) {
              setUrl(r.url);
              setMock(r.mock);
            } else setError(r.error);
          })
        }
      >
        <Link2 className="size-4" aria-hidden /> {t("charges.paymentLink")}
      </button>
      {error && <p className="text-xs text-red-600">{t(error as never)}</p>}
      <Panel open={url !== null} onClose={() => setUrl(null)} title={t("charges.paymentLink")}>
        <p className="mb-2 text-sm">{t("charges.linkReady")}</p>
        <div className="flex gap-2">
          <input className="input font-mono text-xs" readOnly value={url ?? ""} aria-label={t("charges.paymentLink")} />
          <button
            type="button"
            className="btn-secondary"
            onClick={async () => {
              await navigator.clipboard.writeText(url ?? "");
              setCopied(true);
            }}
          >
            <Copy className="size-4" aria-hidden /> {copied ? t("charges.copied") : t("charges.copy")}
          </button>
        </div>
        <a className="btn-primary mt-4" href={url ?? "#"} target="_blank" rel="noopener noreferrer">
          {mock ? t("charges.mockCheckout") : "Stripe Checkout ↗"}
        </a>
        <p className="mt-3 text-xs text-zinc-500">{mock ? t("charges.mockNotice") : t("charges.testCard")}</p>
      </Panel>
    </div>
  );
}

export function CancelChargeButton({ chargeId }: { chargeId: string }) {
  const t = useTranslations();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        className="btn-ghost px-2 text-red-600"
        disabled={pending}
        onClick={() => {
          if (!window.confirm(`${t("charges.cancelCharge")}?`)) return;
          start(async () => {
            const r = await cancelCharge(chargeId);
            if (r && !r.ok && r.error) setError(r.error);
          });
        }}
        aria-label={t("charges.cancelCharge")}
      >
        <XCircle className="size-4" aria-hidden />
      </button>
      {error && <span className="text-xs text-red-600">{t(error as never)}</span>}
    </>
  );
}
