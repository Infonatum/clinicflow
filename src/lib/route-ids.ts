/**
 * Row ids in links and dynamic routes. Demo sandbox ids contain ":" ("sb-<token>:demo-patient-18"), which reaches a
 * route param percent-encoded, so links encode ids and pages decode them before querying.
 */

/** The id in a dynamic route param, or null when the param is not a valid escape (treat that as not found). */
export function routeId(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

/** Path of a patient's page, or of its edit form. */
export function patientPath(id: string, page?: "edit"): string {
  const base = `/patients/${encodeURIComponent(id)}`;
  return page ? `${base}/${page}` : base;
}

/** Path of a policy document's edit form. */
export function documentEditPath(id: string): string {
  return `/settings/documents/${encodeURIComponent(id)}/edit`;
}
