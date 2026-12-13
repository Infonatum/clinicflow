import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { VALIDATION_KEYS, type ValidatableField, validationMessageFor } from "@/lib/native-validation";

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const p = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.set(p, value);
    else for (const [k, v] of flatten(value, p)) out.set(k, v);
  }
  return out;
}

const root = path.resolve(import.meta.dirname, "..");
const load = (locale: string) =>
  flatten(JSON.parse(readFileSync(path.join(root, "messages", `${locale}.json`), "utf8")) as Tree);
const messages = { en: load("en"), pt: load("pt") };
const namespaces = new Set([...messages.en.keys()].map((k) => k.split(".")[0]));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

/** String literals in src that look like message keys ("errors.email", "auth.tooMany", ...). */
function keysUsedInSource(): Map<string, string> {
  const found = new Map<string, string>();
  for (const file of sourceFiles(path.join(root, "src"))) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/["'`]([a-z][A-Za-z]*(?:\.[A-Za-z0-9]+)+)["'`]/g)) {
      const key = m[1] as string;
      if (namespaces.has(key.split(".")[0] as string)) found.set(key, path.relative(root, file));
    }
  }
  return found;
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)/g)].map((m) => m[1]).sort();

describe("validation and error messages follow the app language", () => {
  it("every message key written in the code exists in English and Portuguese", () => {
    const missing: string[] = [];
    for (const [key, file] of keysUsedInSource())
      for (const [locale, map] of Object.entries(messages))
        if (!map.has(key)) missing.push(`${locale}: ${key} (${file})`);
    expect(missing).toEqual([]);
  });

  it("the source scan finds the server validation keys", () => {
    const used = keysUsedInSource();
    for (const key of ["errors.required", "errors.email", "errors.passwordShort", "auth.invalid"])
      expect(used.has(key)).toBe(true);
  });

  it("every native-validation message exists in both languages", () => {
    for (const key of VALIDATION_KEYS) {
      expect(messages.en.get(key), `en: ${key}`).toBeTruthy();
      expect(messages.pt.get(key), `pt: ${key}`).toBeTruthy();
    }
  });

  it("English and Portuguese messages use the same placeholders", () => {
    const mismatched: string[] = [];
    for (const [key, en] of messages.en) {
      const pt = messages.pt.get(key);
      if (pt !== undefined && placeholders(en).join() !== placeholders(pt).join()) mismatched.push(key);
    }
    expect(mismatched).toEqual([]);
  });
});

const NO_PROBLEM = {
  valueMissing: false,
  typeMismatch: false,
  patternMismatch: false,
  tooShort: false,
  tooLong: false,
  rangeUnderflow: false,
  rangeOverflow: false,
  stepMismatch: false,
  badInput: false,
};

function field(
  tagName: string,
  type: string,
  problem: Partial<typeof NO_PROBLEM>,
  attrs: Record<string, string> = {},
  value = "",
): ValidatableField {
  return {
    tagName,
    type,
    value,
    validity: { ...NO_PROBLEM, ...problem },
    getAttribute: (name) => attrs[name] ?? null,
  };
}

describe("validationMessageFor", () => {
  it("maps each native constraint to an app message", () => {
    expect(validationMessageFor(field("INPUT", "text", { valueMissing: true }))).toEqual({
      key: "validation.required",
    });
    expect(validationMessageFor(field("SELECT", "select-one", { valueMissing: true }))).toEqual({
      key: "validation.requiredSelect",
    });
    expect(validationMessageFor(field("INPUT", "email", { typeMismatch: true }))).toEqual({ key: "validation.email" });
    expect(validationMessageFor(field("INPUT", "password", { tooShort: true }, { minlength: "8" }, "abc"))).toEqual({
      key: "validation.tooShort",
      values: { min: "8", length: 3 },
    });
    expect(validationMessageFor(field("INPUT", "number", { rangeUnderflow: true }, { min: "2000" }))).toEqual({
      key: "validation.rangeUnderflow",
      values: { min: "2000" },
    });
    expect(validationMessageFor(field("INPUT", "number", { rangeOverflow: true }, { max: "2100" }))).toEqual({
      key: "validation.rangeOverflow",
      values: { max: "2100" },
    });
    expect(validationMessageFor(field("INPUT", "date", { badInput: true }))).toEqual({ key: "validation.date" });
    expect(validationMessageFor(field("INPUT", "number", { badInput: true }))).toEqual({ key: "validation.number" });
    expect(validationMessageFor(field("INPUT", "text", {}))).toBeNull();
  });

  it("only returns keys listed in VALIDATION_KEYS", () => {
    const keys: readonly string[] = VALIDATION_KEYS;
    const types = ["text", "email", "url", "number", "date", "checkbox", "password"];
    for (const problem of Object.keys(NO_PROBLEM))
      for (const tag of ["INPUT", "SELECT", "TEXTAREA"])
        for (const type of types) {
          const m = validationMessageFor(field(tag, type, { [problem]: true }));
          expect(m && keys.includes(m.key), `${tag} ${type} ${problem}`).toBe(true);
        }
  });
});
