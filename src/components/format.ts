"use client";

import { useLocale } from "next-intl";
import { formatter } from "@/lib/format";
import { isLocale } from "@/lib/locale";

export function useFormat() {
  const raw = useLocale();
  return formatter(isLocale(raw) ? raw : "en");
}
