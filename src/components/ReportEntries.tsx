"use client";

import { EntriesTable, type EntryRow, useCategoryLabel } from "./EntriesTable";

export function ReportEntries({ rows }: { rows: EntryRow[] }) {
  return <EntriesTable rows={rows} showDate />;
}

export function CategoryLabel({ value }: { value: string }) {
  const cat = useCategoryLabel();
  return <>{cat(value)}</>;
}
