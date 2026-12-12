"use client";

import { Sparkles, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { AssistantChat } from "./AssistantChat";

/** Hash that opens the assistant on load (the old /assistant route redirects here). */
const ASSISTANT_HASH = "#ask-ai";

/**
 * Floating "Ask AI" button fixed to the bottom-right corner that opens the assistant in a side drawer.
 * The drawer is a native modal <dialog>: the rest of the page becomes inert (focus stays inside),
 * Esc closes it and focus returns to the button. The chat stays mounted while closed, so the
 * conversation survives closing the drawer and moving between pages.
 */
export function AssistantLauncher() {
  const t = useTranslations("assistant");
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const show = useCallback(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (!d.open) d.showModal();
    d.querySelector<HTMLInputElement>("input")?.focus();
    setOpen(true);
  }, []);
  const close = useCallback(() => dialogRef.current?.close(), []);

  // A click on the backdrop lands on the <dialog> itself; Esc is the keyboard equivalent.
  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    const onClick = (e: MouseEvent) => {
      if (e.target === d) d.close();
    };
    d.addEventListener("click", onClick);
    return () => d.removeEventListener("click", onClick);
  }, []);

  useEffect(() => {
    if (window.location.hash !== ASSISTANT_HASH) return;
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    show();
  }, [show]);

  return (
    <>
      <div className="no-print group fixed right-4 bottom-4 z-40 md:right-6 md:bottom-6">
        <span
          role="presentation"
          className="pointer-events-none absolute top-1/2 right-full mr-3 -translate-y-1/2 whitespace-nowrap rounded-md bg-zinc-900 px-2.5 py-1 text-xs font-medium text-white opacity-0 shadow transition group-hover:opacity-100 group-has-focus-visible:opacity-100"
        >
          {t("launcher")}
        </span>
        <button
          ref={buttonRef}
          type="button"
          onClick={show}
          aria-label={t("launcher")}
          aria-haspopup="dialog"
          aria-expanded={open}
          className="flex size-14 items-center justify-center rounded-full bg-brand-700 text-white shadow-lg shadow-brand-900/25 transition hover:scale-105 hover:bg-brand-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/50 active:scale-95"
        >
          <Sparkles className="size-6" aria-hidden />
        </button>
      </div>
      <dialog
        ref={dialogRef}
        aria-labelledby="assistant-drawer-title"
        onClose={() => {
          setOpen(false);
          buttonRef.current?.focus();
        }}
        className="no-print fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-none bg-white p-0 shadow-2xl backdrop:bg-black/30 sm:w-[28rem] md:w-[32rem]"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-start justify-between gap-3 border-b border-zinc-200 px-5 py-4">
            <div>
              <h2 id="assistant-drawer-title" className="flex items-center gap-2 font-bold text-zinc-900">
                <Sparkles className="size-4 text-brand-700" aria-hidden /> {t("title")}
              </h2>
              <p className="mt-1 text-xs text-zinc-500">{t("subtitle")}</p>
            </div>
            <button type="button" className="btn-ghost shrink-0 px-2" onClick={close} aria-label={t("close")}>
              <X className="size-4" aria-hidden />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-5 py-4">
            <AssistantChat />
          </div>
        </div>
      </dialog>
    </>
  );
}
