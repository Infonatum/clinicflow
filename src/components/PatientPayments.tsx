"use client";

import { EntriesTable, type EntryRow } from "./EntriesTable";

export function PatientPayments({ rows }: { rows: EntryRow[] }) {
  return <EntriesTable rows={rows} showDate />;
}
