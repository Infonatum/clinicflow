"use client";

import { Archive, ArchiveRestore, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { archivePatient, removePatient } from "@/actions/domain";
import { patientPath } from "@/lib/route-ids";

export function PatientActions({ id, archived, canDelete }: { id: string; archived: boolean; canDelete: boolean }) {
  const t = useTranslations();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link href={patientPath(id, "edit")} className="btn-secondary">
        <Pencil className="size-4" aria-hidden /> {t("common.edit")}
      </Link>
      <button
        type="button"
        className="btn-secondary"
        disabled={pending}
        onClick={() => start(async () => void (await archivePatient(id, !archived)))}
      >
        {archived ? <ArchiveRestore className="size-4" aria-hidden /> : <Archive className="size-4" aria-hidden />}
        {archived ? t("patients.restore") : t("patients.archive")}
      </button>
      {canDelete && (
        <button
          type="button"
          className="btn-ghost text-red-600"
          disabled={pending}
          onClick={() => {
            if (!window.confirm(t("common.confirmDelete"))) return;
            start(async () => {
              const r = await removePatient(id);
              if (r && !r.ok && r.error) setError(r.error);
            });
          }}
        >
          <Trash2 className="size-4" aria-hidden /> {t("common.delete")}
        </button>
      )}
      {error && <p className="w-full text-sm text-red-600">{t(error as never)}</p>}
    </div>
  );
}
