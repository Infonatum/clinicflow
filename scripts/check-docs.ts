// Definition of done for documentation (CLAUDE.md, "Definition of done"), checked without any extra package:
// - every variable in .env.example is documented in README.md;
// - every Claude Code skill (.claude/skills/<name>) and subagent (.claude/agents/<name>.md) is named in CLAUDE.md
//   and AGENTS.md;
// - on a pull request (DOCS_DIFF_BASE set), a change to a doc-relevant path must also change README.md, CLAUDE.md
//   or AGENTS.md, unless the PR description has a line "Docs: not needed - <reason>".
// Runs on plain Node (type stripping): `node scripts/check-docs.ts`.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** The documents a change must keep current. */
export const DOC_FILES = ["README.md", "CLAUDE.md", "AGENTS.md"] as const;

/**
 * Paths whose changes usually change what the docs say: features, routes, the assistant, schema, commands,
 * dependencies, environment variables, CI and the Claude Code harness. Tests, docs/ and messages/ are not listed.
 */
export const DOC_RELEVANT: RegExp[] = [
  /^src\//,
  /^assistant\//,
  /^api\//,
  /^db\//,
  /^mcp\//,
  /^scripts\//,
  /^\.claude\//,
  /^\.github\/workflows\//,
  /^package\.json$/,
  /^requirements(-dev)?\.in$/,
  /^\.env\.example$/,
  /^\.mcp\.json$/,
  /^vercel\.json$/,
  /^next\.config\.ts$/,
];

/** Opt-out line for a PR whose doc-relevant change needs no doc update: "Docs: not needed - <reason>". */
export const OPT_OUT = /^\s*(?:[-*]\s*(?:\[[xX ]\]\s*)?)?docs:\s*not needed\b\s*[-:–—]?\s*\S/im;

/** Variable names declared in .env.example (commented lines are ignored). */
export function envVarNames(text: string): string[] {
  const names: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([A-Z][A-Z0-9_]*)\s*=/.exec(line);
    if (match?.[1]) names.push(match[1]);
  }
  return names;
}

/** Problems for .env.example variables that README.md never names in backticks. */
export function checkEnvDocumented(envExample: string, readme: string): string[] {
  return envVarNames(envExample)
    .filter((name) => !readme.includes(`\`${name}\``))
    .map((name) => `README.md: environment variable ${name} from .env.example is not documented`);
}

/** Whether a doc names a skill or subagent: in backticks, or by its file path (`agents/<name>.md`, `<name>/SKILL.md`). */
export function namesHarnessItem(docText: string, name: string): boolean {
  return [`\`${name}\``, `agents/${name}.md`, `skills/${name}/`].some((form) => docText.includes(form));
}

/** Problems for skills or subagents that a doc does not name. */
export function checkHarnessListed(names: string[], docName: string, docText: string): string[] {
  return names
    .filter((name) => !namesHarnessItem(docText, name))
    .map((name) => `${docName}: ${name} is not listed (every skill in .claude/skills and agent in .claude/agents)`);
}

/** Problem when a PR changes doc-relevant paths without touching the docs and without the opt-out line. */
export function checkDocsChanged(changed: string[], prBody: string): string[] {
  const relevant = changed.filter((file) => DOC_RELEVANT.some((re) => re.test(file)));
  if (relevant.length === 0) return [];
  if (changed.some((file) => (DOC_FILES as readonly string[]).includes(file))) return [];
  if (OPT_OUT.test(prBody)) return [];
  const shown = relevant.slice(0, 5).join(", ") + (relevant.length > 5 ? `, and ${relevant.length - 5} more` : "");
  return [
    `This change touches ${shown} but none of ${DOC_FILES.join(", ")}. Update the docs that describe it, ` +
      `or add a line "Docs: not needed - <reason>" to the pull request description.`,
  ];
}

/** Skill names (folders with a SKILL.md) and subagent names (.md files) in the Claude Code harness. */
export function harnessNames(root: string): string[] {
  const names: string[] = [];
  const skills = path.join(root, ".claude", "skills");
  if (existsSync(skills)) {
    for (const entry of readdirSync(skills, { withFileTypes: true })) {
      if (entry.isDirectory() && existsSync(path.join(skills, entry.name, "SKILL.md"))) names.push(entry.name);
    }
  }
  const agents = path.join(root, ".claude", "agents");
  if (existsSync(agents)) {
    for (const entry of readdirSync(agents, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".md")) names.push(entry.name.slice(0, -3));
    }
  }
  return names.sort();
}

/** Checks that hold on every commit: env vars in the README, skills and agents in CLAUDE.md and AGENTS.md. */
export function checkRepository(root: string): string[] {
  const read = (file: string) => (existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), "utf8") : "");
  const problems: string[] = [];
  for (const file of DOC_FILES) if (!existsSync(path.join(root, file))) problems.push(`${file} is missing`);
  problems.push(...checkEnvDocumented(read(".env.example"), read("README.md")));
  const names = harnessNames(root);
  problems.push(...checkHarnessListed(names, "CLAUDE.md", read("CLAUDE.md")));
  problems.push(...checkHarnessListed(names, "AGENTS.md", read("AGENTS.md")));
  return problems;
}

/** Files changed between `base` and HEAD, from git (no shell). */
export function changedFiles(root: string, base: string): string[] {
  const out = execFileSync("git", ["diff", "--name-only", base, "HEAD"], { cwd: root, encoding: "utf8" });
  return out.split("\n").filter(Boolean);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = process.cwd();
  const problems = checkRepository(root);
  const base = process.env.DOCS_DIFF_BASE;
  if (base) problems.push(...checkDocsChanged(changedFiles(root, base), process.env.PR_BODY ?? ""));
  if (problems.length) {
    console.error(`Documentation is not up to date (CLAUDE.md, "Definition of done"):\n- ${problems.join("\n- ")}`);
    process.exit(1);
  }
  console.log(
    base
      ? "Docs: env vars, skills and agents documented; doc-relevant changes come with a doc update or an opt-out."
      : "Docs: env vars, skills and agents documented (set DOCS_DIFF_BASE to also check a branch's changes).",
  );
}
