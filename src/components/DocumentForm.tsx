"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { saveDocument } from "@/actions/domain";
import type { ClinicDocument } from "@/db/schema";
import { DOCUMENT_BODY_MAX, DOCUMENT_TITLE_MAX } from "@/lib/validation";
import { FieldError } from "./ui";

/** Add or edit a policy document. Saving re-chunks and re-embeds it, so Ask AI answers from the new text at once. */
export function DocumentForm({ document }: { document?: ClinicDocument }) {
  const t = useTranslations();
  const uiLocale = useLocale();
  const [state, action, pending] = useActionState(saveDocument, null);
  // Controlled fields: a form action resets uncontrolled inputs, which would wipe the text after a validation error.
  const [title, setTitle] = useState(document?.title ?? "");
  const [locale, setLocale] = useState<string>(document?.locale ?? uiLocale);
  const [body, setBody] = useState(document?.body ?? "");
  const fe = state?.fieldErrors ?? {};
  const err = (k: string) => (fe[k] ? t(fe[k] as never) : undefined);
  return (
    <form action={action} className="card space-y-4">
      {document && <input type="hidden" name="id" value={document.id} />}
      <div className="grid gap-4 md:grid-cols-[1fr_12rem]">
        <div>
          <label className="label" htmlFor="title">
            {t("documents.docTitle")}
          </label>
          <input
            className="input"
            id="title"
            name="title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            maxLength={DOCUMENT_TITLE_MAX}
          />
          <FieldError message={err("title")} />
        </div>
        <div>
          <label className="label" htmlFor="locale">
            {t("documents.language")}
          </label>
          <select
            className="input"
            id="locale"
            name="locale"
            value={locale}
            onChange={(e) => setLocale(e.target.value)}
          >
            <option value="en">English</option>
            <option value="pt">Português</option>
          </select>
          <FieldError message={err("locale")} />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="body">
          {t("documents.body")}
        </label>
        <textarea
          className="input min-h-80 font-mono text-sm"
          id="body"
          name="body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          required
          maxLength={DOCUMENT_BODY_MAX}
        />
        <p className="mt-1 flex flex-wrap justify-between gap-2 text-xs text-zinc-500">
          <span>{t("documents.bodyHint")}</span>
          <span>{t("documents.characters", { count: body.length, max: DOCUMENT_BODY_MAX })}</span>
        </p>
        <FieldError message={err("body")} />
      </div>
      <p className="text-sm text-amber-700">{t("documents.privacyHint")}</p>
      {state?.error && <p className="text-sm text-red-600">{t(state.error as never)}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? t("documents.saving") : t("common.save")}
        </button>
        <Link href="/settings#policy-documents" className="btn-secondary">
          {t("common.cancel")}
        </Link>
      </div>
    </form>
  );
}
