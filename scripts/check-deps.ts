// Enforces the dependency policy in docs/dependencies.md (spec §7a) without any extra package:
// - every package.json dependency, devDependency and override is an exact, stable version (no ^, ~, ranges,
//   tags, URLs or prereleases);
// - every requirements*.in entry is pinned with == and matches the hash-locked requirements*.txt;
// - every line of requirements*.txt is ==-pinned and carries --hash;
// - every direct dependency appears in docs/dependencies.md with the same version.
// Runs on plain Node (type stripping), so the CI `security` job needs no `npm ci`: `node scripts/check-deps.ts`.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export type Pin = { name: string; version: string; source: string };
export type Result = { pins: Pin[]; problems: string[] };

const EXACT = /^\d+\.\d+\.\d+$/;
const PRERELEASE = /^\d+\.\d+\.\d+[-+]/;

/** Why `spec` is not an exact, stable npm version, or null when it is. */
export function npmSpecProblem(spec: string): string | null {
  if (EXACT.test(spec)) return null;
  if (PRERELEASE.test(spec)) return "is a prerelease or build tag, not a stable release";
  return "is not an exact version (no ^, ~, ranges, tags, URLs or workspace specs)";
}

type PackageJson = {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  overrides?: Record<string, unknown>;
};

/** Direct npm pins (dependencies + devDependencies) and pins found in `overrides`. */
export function checkPackageJson(text: string): Result & { overrides: Pin[] } {
  const pkg = JSON.parse(text) as PackageJson;
  const pins: Pin[] = [];
  const overrides: Pin[] = [];
  const problems: string[] = [];
  for (const field of ["dependencies", "devDependencies"] as const) {
    for (const [name, version] of Object.entries(pkg[field] ?? {})) {
      const problem = npmSpecProblem(version);
      if (problem) problems.push(`package.json ${field}: ${name}@${version} ${problem}`);
      pins.push({ name, version, source: `package.json ${field}` });
    }
  }
  const walk = (node: unknown, trail: string) => {
    if (typeof node === "string") {
      const name = trail.split(" > ").at(-1) ?? trail;
      const problem = npmSpecProblem(node);
      if (problem) problems.push(`package.json overrides: ${trail}@${node} ${problem}`);
      overrides.push({ name, version: node, source: `package.json overrides (${trail})` });
    } else if (node && typeof node === "object") {
      for (const [key, value] of Object.entries(node)) walk(value, trail ? `${trail} > ${key}` : key);
    }
  };
  walk(pkg.overrides ?? {}, "");
  return { pins, overrides, problems };
}

/** PEP 503 name normalization, extras dropped: "Psycopg[binary]" -> "psycopg". */
export function normalizePy(name: string): string {
  return name
    .replace(/\[.*\]$/, "")
    .trim()
    .toLowerCase()
    .replace(/[-_.]+/g, "-");
}

const PY_PIN = /^([A-Za-z0-9][A-Za-z0-9._-]*(?:\[[A-Za-z0-9._,\s-]+\])?)\s*==\s*([A-Za-z0-9.+!-]+)\s*(?:;.*)?$/;

/** Pins of a requirements*.in file. Only `-r`/`-c` options and `name==version` lines are accepted. */
export function checkRequirementsIn(text: string, file: string): Result {
  const pins: Pin[] = [];
  const problems: string[] = [];
  text.split("\n").forEach((raw, i) => {
    const line = raw.replace(/\s+#.*$/, "").trim();
    if (!line || line.startsWith("#")) return;
    if (/^-[rc]\s+\S+$/.test(line)) return;
    const match = PY_PIN.exec(line);
    if (!match?.[1] || !match[2] || match[2].includes("*")) {
      problems.push(`${file}:${i + 1}: "${line}" is not pinned with == to an exact version`);
      return;
    }
    if (/(a|b|rc|dev)\d*$/i.test(match[2])) {
      problems.push(`${file}:${i + 1}: ${match[1]}==${match[2]} is a prerelease, not a stable release`);
    }
    pins.push({ name: match[1], version: match[2], source: file });
  });
  return { pins, problems };
}

/** Locked versions of a hashed requirements*.txt (uv/pip-compile output), keyed by normalized name. */
export function checkRequirementsTxt(text: string, file: string): { locked: Map<string, string>; problems: string[] } {
  const locked = new Map<string, string>();
  const problems: string[] = [];
  // Join backslash continuations so each requirement is one logical line.
  const logical = text.replace(/\\\r?\n/g, " ").split("\n");
  for (const raw of logical) {
    const line = raw.replace(/(^|\s)#.*$/, "").trim();
    if (!line || /^--[a-z-]+(=|\s|$)/.test(line)) continue; // global options such as --index-url
    const [requirement = "", ...options] = line.split(/\s+(?=--)/);
    const match = PY_PIN.exec(requirement.trim());
    if (!match?.[1] || !match[2]) {
      problems.push(`${file}: "${requirement.trim()}" is not pinned with ==`);
      continue;
    }
    if (!options.some((o) => o.startsWith("--hash="))) {
      problems.push(`${file}: ${match[1]}==${match[2]} has no --hash (regenerate with --generate-hashes)`);
    }
    locked.set(normalizePy(match[1]), match[2]);
  }
  return { locked, problems };
}

/**
 * Package -> version pairs documented in docs/dependencies.md: every markdown table row whose second
 * column is a version ("| package | version | ... |"). A cell may list several packages ("react, react-dom" or "a / b") with one shared version or one per package.
 */
export function parseDependencyDoc(text: string): { documented: Map<string, Set<string>>; problems: string[] } {
  const documented = new Map<string, Set<string>>();
  const problems: string[] = [];
  const add = (name: string, version: string) => {
    const key = name.trim().replace(/^`|`$/g, "");
    if (!key) return;
    const set = documented.get(key) ?? new Set<string>();
    set.add(version.trim());
    documented.set(key, set);
  };
  for (const line of text.split("\n")) {
    if (!line.trim().startsWith("|")) continue;
    const cells = line
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((c) => c.trim());
    const [namesCell = "", versionsCell = ""] = cells;
    if (!/^\d/.test(versionsCell)) continue; // header or separator row
    const names = namesCell.split(/\s*,\s*|\s+\/\s+/).filter(Boolean);
    const versions = versionsCell.split(/\s+\/\s+/).filter(Boolean);
    if (versions.length === 1) for (const n of names) add(n, versions[0] ?? "");
    else if (versions.length === names.length)
      names.forEach((n, i) => {
        add(n, versions[i] ?? "");
      });
    else problems.push(`docs/dependencies.md: cannot pair packages and versions in row "${line.trim()}"`);
  }
  return { documented, problems };
}

/** Missing or mismatched entries in docs/dependencies.md for the given pins. */
export function compareWithDoc(pins: Pin[], documented: Map<string, Set<string>>, python: boolean): string[] {
  const problems: string[] = [];
  const lookup = new Map<string, Set<string>>();
  for (const [name, versions] of documented) lookup.set(python ? normalizePy(name) : name, versions);
  for (const pin of pins) {
    const key = python ? normalizePy(pin.name) : pin.name;
    const versions = lookup.get(key);
    if (!versions) problems.push(`docs/dependencies.md: ${pin.name} (${pin.source}) is not documented`);
    else if (!versions.has(pin.version))
      problems.push(
        `docs/dependencies.md: ${pin.name} is ${pin.version} in ${pin.source} but documented as ${[...versions].join(", ")}`,
      );
  }
  return problems;
}

/** Runs every check against the repository at `root`. */
export function checkRepository(root: string): string[] {
  const read = (file: string) => readFileSync(path.join(root, file), "utf8");
  const problems: string[] = [];

  const npm = checkPackageJson(read("package.json"));
  problems.push(...npm.problems);

  const doc = parseDependencyDoc(read("docs/dependencies.md"));
  problems.push(...doc.problems);
  problems.push(...compareWithDoc(npm.pins, doc.documented, false));
  const docText = read("docs/dependencies.md");
  for (const o of npm.overrides) {
    if (!docText.includes(o.name) || !docText.includes(o.version))
      problems.push(`docs/dependencies.md: override ${o.name}@${o.version} (${o.source}) is not documented`);
  }

  const pyPins: Pin[] = [];
  for (const base of ["requirements", "requirements-dev"]) {
    const inFile = `${base}.in`;
    const txtFile = `${base}.txt`;
    if (!existsSync(path.join(root, inFile))) continue;
    const pins = checkRequirementsIn(read(inFile), inFile);
    problems.push(...pins.problems);
    pyPins.push(...pins.pins);
    if (!existsSync(path.join(root, txtFile))) {
      problems.push(`${txtFile} is missing: compile ${inFile} with --generate-hashes`);
      continue;
    }
    const lock = checkRequirementsTxt(read(txtFile), txtFile);
    problems.push(...lock.problems);
    for (const pin of pins.pins) {
      const lockedVersion = lock.locked.get(normalizePy(pin.name));
      if (lockedVersion !== pin.version)
        problems.push(
          `${txtFile}: ${pin.name} is ${lockedVersion ?? "absent"} but ${inFile} pins ${pin.version} (recompile the lock)`,
        );
    }
  }
  problems.push(...compareWithDoc(pyPins, doc.documented, true));
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problems = checkRepository(process.cwd());
  if (problems.length) {
    console.error(`Dependency policy violations (docs/dependencies.md):\n- ${problems.join("\n- ")}`);
    process.exit(1);
  }
  console.log("Dependencies: all pinned exactly, locked with hashes and documented.");
}
