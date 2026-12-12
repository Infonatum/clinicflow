// Fails when en.json and pt.json do not have the same keys, or a value is empty.
import { readFileSync } from "node:fs";

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.set(path, value);
    else for (const [k, v] of flatten(value, path)) out.set(k, v);
  }
  return out;
}

const load = (locale: string) => flatten(JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")) as Tree);

const en = load("en");
const pt = load("pt");
const problems: string[] = [];
for (const key of en.keys()) if (!pt.has(key)) problems.push(`missing in pt: ${key}`);
for (const key of pt.keys()) if (!en.has(key)) problems.push(`missing in en: ${key}`);
for (const [locale, map] of [
  ["en", en],
  ["pt", pt],
] as const)
  for (const [key, value] of map) if (!value.trim()) problems.push(`empty in ${locale}: ${key}`);

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`i18n ok: ${en.size} keys in en and pt`);
