// Browsers write native form-validation bubbles (required, type="email", minLength, min/max...) in the
// browser's own language. The app replaces that text with its own messages ("validation.*" in
// messages/*.json), so the bubble follows the screen language instead.

/** The subset of a form control that decides which message to show. */
export type ValidatableField = {
  tagName: string;
  type: string;
  value: string;
  validity: Pick<
    ValidityState,
    | "valueMissing"
    | "typeMismatch"
    | "patternMismatch"
    | "tooShort"
    | "tooLong"
    | "rangeUnderflow"
    | "rangeOverflow"
    | "stepMismatch"
    | "badInput"
  >;
  getAttribute(name: string): string | null;
};

export type ValidationMessage = { key: string; values?: Record<string, string | number> };

/** Every key validationMessageFor can return; tests check they exist in every language. */
export const VALIDATION_KEYS = [
  "validation.required",
  "validation.requiredSelect",
  "validation.requiredChoice",
  "validation.email",
  "validation.url",
  "validation.typeMismatch",
  "validation.pattern",
  "validation.tooShort",
  "validation.tooLong",
  "validation.rangeUnderflow",
  "validation.rangeOverflow",
  "validation.step",
  "validation.number",
  "validation.date",
  "validation.badInput",
] as const;

const DATE_TYPES = new Set(["date", "datetime-local", "month", "week", "time"]);

/** Returns the message for the first failing constraint, or null when the field has no native problem. */
export function validationMessageFor(field: ValidatableField): ValidationMessage | null {
  const v = field.validity;
  const tag = field.tagName.toLowerCase();
  const type = (field.type || "").toLowerCase();
  const attr = (name: string) => field.getAttribute(name) ?? "";
  if (v.badInput) {
    if (type === "number") return { key: "validation.number" };
    if (DATE_TYPES.has(type)) return { key: "validation.date" };
    return { key: "validation.badInput" };
  }
  if (v.valueMissing) {
    if (tag === "select") return { key: "validation.requiredSelect" };
    if (type === "checkbox" || type === "radio") return { key: "validation.requiredChoice" };
    return { key: "validation.required" };
  }
  if (v.typeMismatch) {
    if (type === "email") return { key: "validation.email" };
    if (type === "url") return { key: "validation.url" };
    return { key: "validation.typeMismatch" };
  }
  if (v.tooShort) return { key: "validation.tooShort", values: { min: attr("minlength"), length: field.value.length } };
  if (v.tooLong) return { key: "validation.tooLong", values: { max: attr("maxlength") } };
  if (v.rangeUnderflow) return { key: "validation.rangeUnderflow", values: { min: attr("min") } };
  if (v.rangeOverflow) return { key: "validation.rangeOverflow", values: { max: attr("max") } };
  if (v.stepMismatch) return { key: "validation.step" };
  if (v.patternMismatch) return { key: "validation.pattern" };
  return null;
}
