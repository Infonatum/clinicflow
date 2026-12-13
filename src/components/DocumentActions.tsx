"use client";

import { Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { removeDocument } from "@/actions/domain";

export function DocumentActions({ id, title }: { id: string; title: string }) {
  const t = useTranslations();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex items-center justify-end gap-1">
      <Link
        href={`/settings/documents/${encodeURIComponent(id)}/edit`}
        className="btn-ghost px-2"
        aria-label={`${t("common.edit")}: ${title}`}
      >
        <Pencil className="size-4" aria-hidden />
      </Link>
      <button
        type="button"
        className="btn-ghost px-2 text-red-600"
        aria-label={`${t("common.delete")}: ${title}`}
        disabled={pending}
        onClick={() => {
          if (!window.confirm(t("common.confirmDelete"))) return;
          start(async () => {
            const r = await removeDocument(id);
            if (r && !r.ok && r.error) setError(r.error);
          });
        }}
      >
        <Trash2 className="size-4" aria-hidden />
      </button>
      {error && <p className="text-sm text-red-600">{t(error as never)}</p>}
    </div>
  );
}
