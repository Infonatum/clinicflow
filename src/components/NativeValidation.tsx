"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { validationMessageFor } from "@/lib/native-validation";

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function isControl(target: EventTarget | null): target is Control {
  return (
    target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement
  );
}

/**
 * Mounted once in the root layout: every form in the app gets native validation bubbles in the app's
 * language. "invalid" does not bubble, so the listener captures it on the document.
 */
export function NativeValidation() {
  const t = useTranslations();

  useEffect(() => {
    const clear = (target: EventTarget | null) => {
      if (isControl(target)) target.setCustomValidity("");
    };
    const onInvalid = (e: Event) => {
      const el = e.target;
      if (!isControl(el)) return;
      el.setCustomValidity("");
      const message = validationMessageFor(el);
      if (message) el.setCustomValidity(t(message.key as never, message.values as never));
    };
    const onEdit = (e: Event) => clear(e.target);
    // A value set by code (no input event) must not keep an old message: reset the whole form right
    // before the browser validates it on submit.
    const onSubmitClick = (e: Event) => {
      const button = e.target instanceof Element ? e.target.closest("button, input") : null;
      const form = button && "form" in button ? (button as HTMLButtonElement).form : null;
      if (!form || (button as HTMLButtonElement).type !== "submit") return;
      for (const el of Array.from(form.elements)) clear(el);
    };
    document.addEventListener("invalid", onInvalid, true);
    document.addEventListener("input", onEdit, true);
    document.addEventListener("change", onEdit, true);
    document.addEventListener("click", onSubmitClick, true);
    return () => {
      document.removeEventListener("invalid", onInvalid, true);
      document.removeEventListener("input", onEdit, true);
      document.removeEventListener("change", onEdit, true);
      document.removeEventListener("click", onSubmitClick, true);
    };
  }, [t]);

  return null;
}
