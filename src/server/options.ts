import "server-only";
import type { Option } from "@/components/EntryForm";
import { formatter } from "@/lib/format";
import type { Locale } from "@/lib/locale";
import { categories, listCharges, listPatients } from "./data";

export async function formOptions(clinicId: string, locale: Locale) {
  const f = formatter(locale);
  const [patients, charges, cats] = await Promise.all([
    listPatients(clinicId, "", "active"),
    listCharges(clinicId, { status: "open" }),
    categories(clinicId),
  ]);
  const patientOptions: Option[] = patients.map((p) => ({ id: p.id, label: p.fullName }));
  const chargeOptions: Option[] = charges.map((c) => ({
    id: c.id,
    patientId: c.patientId,
    remainingCents: c.remainingCents,
    label: `${c.patientName} · ${c.description} · ${f.money(c.remainingCents)}`,
  }));
  return { patients: patientOptions, charges: chargeOptions, categories: cats };
}
