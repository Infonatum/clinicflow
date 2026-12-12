import type { Locale } from "./locale";

/**
 * The template demo accounts, one per language, each with its own fictitious clinic (seeded daily).
 * Visitors never use them directly: "Try the demo" copies the clinic into a private sandbox.
 */
export const DEMO_ACCOUNTS = {
  en: {
    email: "demo@clinicflow.app",
    clinicId: "00000000-0000-4000-8000-000000000001",
    userId: "demo-user",
    idPrefix: "demo",
    clinicName: "Infonatum Clinic",
  },
  pt: {
    email: "demo-pt@clinicflow.app",
    clinicId: "00000000-0000-4000-8000-000000000002",
    userId: "demo-pt-user",
    idPrefix: "demo-pt",
    clinicName: "Clínica Infonatum",
  },
} as const satisfies Record<Locale, unknown>;

/** The English demo (the one the evals and the MCP server use). */
export const DEMO_EMAIL = DEMO_ACCOUNTS.en.email;
export const DEMO_CLINIC_ID = DEMO_ACCOUNTS.en.clinicId;

