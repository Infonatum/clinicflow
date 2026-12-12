"use client";

import { X } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

/** Accessible modal built on the native <dialog> element. */
export function Panel({
  title,
  open,
  onClose,
  children,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="m-auto w-full max-w-2xl rounded-xl p-0 backdrop:bg-black/40"
      aria-label={title}
    >
      <div className="flex items-center justify-between border-b px-5 py-3">
        <h2 className="font-bold">{title}</h2>
        <button type="button" className="btn-ghost px-2" onClick={onClose} aria-label="Close">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <div className="p-5">{open && children}</div>
    </dialog>
  );
}
