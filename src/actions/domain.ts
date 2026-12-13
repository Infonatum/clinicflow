"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { currentLocale, localeContext } from "@/i18n/server";
import { requireSession } from "@/lib/auth";
import { parseMoneyToCents } from "@/lib/money";
import { patientPath } from "@/lib/route-ids";
import { chargeInput, documentInput, entryInput, patientInput } from "@/lib/validation";
import * as data from "@/server/data";
import { hit, LIMITS } from "@/server/rate-limit";
import { type ActionResult, fromZod, str } from "./result";

const TOO_MANY = { ok: false, error: "errors.tooMany" } as const;

/** The signed-in clinic, or null when it has made too many changes in the last minute. */
async function writer() {
  const session = await requireSession();
  return (await hit(["writes", session.clinicId], LIMITS.writesPerClinic)) ? session : null;
}

function ruleError(e: unknown): ActionResult {
  if (e instanceof data.RuleError) return { ok: false, error: e.key };
  if (e instanceof data.NotFoundError) return { ok: false, error: "errors.notFound" };
  throw e;
}

// ---------------------------------------------------------------- patients
export async function savePatient(_: ActionResult, form: FormData): Promise<ActionResult> {
  const session = await writer();
  if (!session) return TOO_MANY;
  const { clinicId } = session;
  const { locale, today } = await localeContext();
  const parsed = patientInput(locale, today).safeParse({
    fullName: str(form, "fullName"),
    phone: str(form, "phone"),
    email: str(form, "email"),
    birthDate: str(form, "birthDate"),
    taxId: str(form, "taxId"),
    notes: str(form, "notes"),
  });
  if (!parsed.success) return fromZod(parsed.error);
  const id = str(form, "id");
  let targetId = id;
  try {
    if (id) await data.updatePatient(clinicId, id, parsed.data);
    else targetId = (await data.createPatient(clinicId, parsed.data))?.id ?? "";
  } catch (e) {
    return ruleError(e);
  }
  revalidatePath("/patients");
  redirect(patientPath(targetId));
}

export async function archivePatient(id: string, archived: boolean): Promise<ActionResult> {
  const session = await writer();
  if (!session) return TOO_MANY;
  const { clinicId } = session;
  try {
    await data.setPatientArchived(clinicId, z.string().min(1).parse(id), archived);
  } catch (e) {
    return ruleError(e);
  }
  revalidatePath(patientPath(id));
  return { ok: true };
}

export async function removePatient(id: string): Promise<ActionResult> {
  const session = await writer();
  if (!session) return TOO_MANY;
  const { clinicId } = session;
  try {
    await data.deletePatient(clinicId, z.string().min(1).parse(id));
  } catch (e) {
    return ruleError(e);
  }
  revalidatePath("/patients");
  redirect("/patients");
}

// ---------------------------------------------------------------- charges
export async function saveCharge(_: ActionResult, form: FormData): Promise<ActionResult> {
  const session = await writer();
  if (!session) return TOO_MANY;
  const { clinicId } = session;
  const locale = await currentLocale();
  const parsed = chargeInput.safeParse({
    patientId: str(form, "patientId"),
    description: str(form, "description"),
    amountCents: parseMoneyToCents(str(form, "amount"), locale) ?? -1,
    dueDate: str(form, "dueDate"),
  });
  if (!parsed.success) return fromZod(parsed.error);
  try {
    await data.createCharge(clinicId, parsed.data);
  } catch (e) {
    return ruleError(e);
  }
  revalidatePath("/dashboard");
  revalidatePath(patientPath(parsed.data.patientId));
  return { ok: true };
}

export async function cancelCharge(id: string): Promise<ActionResult> {
  const session = await writer();
  if (!session) return TOO_MANY;
  const { clinicId } = session;
  try {
    await data.cancelCharge(clinicId, z.string().min(1).parse(id));
  } catch (e) {
    return ruleError(e);
  }
  revalidatePath("/dashboard");
  revalidatePath("/patients", "layout");
  return { ok: true };
}

// ---------------------------------------------------------------- cash entries
export async function saveEntry(_: ActionResult, form: FormData): Promise<ActionResult> {
  const session = await writer();
  if (!session) return TOO_MANY;
  const { clinicId } = session;
  const { locale, paymentMethods } = await localeContext();
  const method = str(form, "paymentMethod");
  const id = str(form, "id");
  // New entries only take this language's methods; an edit may keep a method recorded in the other language.
  const offered: readonly string[] = paymentMethods;
  const parsed = entryInput.safeParse({
    type: str(form, "type"),
    date: str(form, "date"),
    description: str(form, "description"),
    category: str(form, "category"),
    amountCents: parseMoneyToCents(str(form, "amount"), locale) ?? -1,
    paymentMethod: id || offered.includes(method) ? method : "invalid",
    patientId: str(form, "patientId") || null,
    chargeId: str(form, "chargeId") || null,
  });
  if (!parsed.success) return fromZod(parsed.error);
  try {
    if (id) await data.updateEntry(clinicId, id, parsed.data);
    else await data.createEntry(clinicId, parsed.data);
  } catch (e) {
    return ruleError(e);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function removeEntry(id: string): Promise<ActionResult> {
  const session = await writer();
  if (!session) return TOO_MANY;
  const { clinicId } = session;
  try {
    await data.deleteEntry(clinicId, z.string().min(1).parse(id));
  } catch (e) {
    return ruleError(e);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

// ---------------------------------------------------------------- settings
export async function saveSettings(_: ActionResult, form: FormData): Promise<ActionResult> {
  const session = await writer();
  if (!session) return TOO_MANY;
  const { clinicId, isDemo } = session;
  if (isDemo) return { ok: false, error: "errors.demoReadOnly" };
  const name = str(form, "name").trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 120)
    return { ok: false, fieldErrors: { name: name ? "errors.clinicName" : "errors.required" } };
  await data.renameClinic(clinicId, name);
  revalidatePath("/", "layout");
  return { ok: true };
}

// ---------------------------------------------------------------- policy documents
/**
 * Creates or replaces a policy document; the data layer re-chunks and re-embeds it. Allowed in demo sandboxes, which
 * are private and disposable, so a visitor can change a policy and ask Ask AI about it. Counts as one write.
 */
export async function saveDocument(_: ActionResult, form: FormData): Promise<ActionResult> {
  const session = await writer();
  if (!session) return TOO_MANY;
  const parsed = documentInput.safeParse({
    title: str(form, "title"),
    locale: str(form, "locale"),
    body: str(form, "body"),
  });
  if (!parsed.success) return fromZod(parsed.error);
  try {
    await data.saveClinicDocument(session.clinicId, parsed.data, str(form, "id") || undefined);
  } catch (e) {
    return ruleError(e);
  }
  revalidatePath("/settings");
  redirect("/settings#policy-documents");
}

export async function removeDocument(id: string): Promise<ActionResult> {
  const session = await writer();
  if (!session) return TOO_MANY;
  try {
    await data.deleteClinicDocument(session.clinicId, z.string().min(1).parse(id));
  } catch (e) {
    return ruleError(e);
  }
  revalidatePath("/settings");
  return { ok: true };
}
