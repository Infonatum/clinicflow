import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  checkDocsChanged,
  checkEnvDocumented,
  checkHarnessListed,
  checkRepository,
  envVarNames,
  harnessNames,
} from "../scripts/check-docs";

describe("envVarNames", () => {
  it("reads assignments and skips comments and blank lines", () => {
    expect(envVarNames("# NOT_THIS=1\nDATABASE_URL=postgres://x\n\nSTRIPE_MOCK=\n  CRON_SECRET = y\n")).toEqual([
      "DATABASE_URL",
      "STRIPE_MOCK",
      "CRON_SECRET",
    ]);
  });
});

describe("checkEnvDocumented", () => {
  it("passes when every variable is named in backticks", () => {
    expect(checkEnvDocumented("A_KEY=\nB_KEY=\n", "| `A_KEY`, `B_KEY` | yes |")).toEqual([]);
  });

  it("flags a variable missing from the README, even as a prefix of another", () => {
    const problems = checkEnvDocumented("STRIPE_MOCK=\nSTRIPE=\n", "`STRIPE_MOCK` only");
    expect(problems).toEqual(["README.md: environment variable STRIPE from .env.example is not documented"]);
  });
});

describe("checkHarnessListed", () => {
  it("accepts a name in backticks or a link to the agent or skill file", () => {
    const doc =
      "[`seed-data`](x), [review](.claude/agents/security-reviewer.md), [s](.claude/skills/add-eval-case/SKILL.md)";
    expect(checkHarnessListed(["seed-data", "security-reviewer", "add-eval-case"], "AGENTS.md", doc)).toEqual([]);
  });

  it("flags a skill or agent the doc does not name", () => {
    expect(checkHarnessListed(["seed-data", "new-agent"], "CLAUDE.md", "`seed-data`")).toEqual([
      "CLAUDE.md: new-agent is not listed (every skill in .claude/skills and agent in .claude/agents)",
    ]);
  });
});

describe("checkDocsChanged", () => {
  it("ignores changes that are not doc-relevant", () => {
    expect(checkDocsChanged(["tests/finance.test.ts", "docs/spec.md", "messages/en.json"], "")).toEqual([]);
  });

  it("passes doc-relevant changes that update a doc", () => {
    expect(checkDocsChanged(["src/app/page.tsx", "README.md"], "")).toEqual([]);
    expect(checkDocsChanged([".claude/agents/x.md", "CLAUDE.md"], "")).toEqual([]);
    expect(checkDocsChanged(["package.json", "AGENTS.md"], "")).toEqual([]);
  });

  it("fails doc-relevant changes without a doc update", () => {
    for (const file of [
      "src/server/data.ts",
      "assistant/tools.py",
      "db/migrations/0009_x.sql",
      ".env.example",
      ".github/workflows/ci.yml",
      "requirements-dev.in",
      "package.json",
    ]) {
      expect(checkDocsChanged([file], "Fixes a bug.")).toHaveLength(1);
    }
  });

  it("lists at most five files in the message", () => {
    const files = Array.from({ length: 7 }, (_, i) => `src/f${i}.ts`);
    expect(checkDocsChanged(files, "")[0]).toMatch(/src\/f4\.ts, and 2 more/);
  });

  it("accepts the opt-out line with a reason, also as a ticked checklist item", () => {
    expect(checkDocsChanged(["src/a.ts"], "Summary\n\nDocs: not needed - internal refactor")).toEqual([]);
    expect(checkDocsChanged(["src/a.ts"], "- [x] docs: not needed: typo fix")).toEqual([]);
  });

  it("rejects the opt-out without a reason or inside other text", () => {
    expect(checkDocsChanged(["src/a.ts"], "Docs: not needed")).toHaveLength(1);
    expect(checkDocsChanged(["src/a.ts"], "I think Docs: not needed - here")).toHaveLength(1);
  });
});

describe("checkRepository", () => {
  let root = "";
  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  const setup = (files: Record<string, string>) => {
    root = mkdtempSync(path.join(tmpdir(), "check-docs-"));
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), content);
    }
    return root;
  };

  const base = {
    ".env.example": "# comment\nCRON_SECRET=\n",
    "README.md": "| `CRON_SECRET` | yes |",
    "CLAUDE.md": "Skills: `seed-data`. Subagent `migration-reviewer`.",
    "AGENTS.md": "- [`seed-data`](x) and [`migration-reviewer`](y)",
    ".claude/skills/seed-data/SKILL.md": "---\nname: seed-data\n---\n",
    ".claude/agents/migration-reviewer.md": "---\nname: migration-reviewer\n---\n",
  };

  it("passes a consistent repository and finds skills and agents", () => {
    expect(harnessNames(setup(base))).toEqual(["migration-reviewer", "seed-data"]);
    expect(checkRepository(root)).toEqual([]);
  });

  it("catches a new agent, a new env var and a missing doc", () => {
    const { "AGENTS.md": _agents, ...rest } = base;
    const problems = checkRepository(
      setup({
        ...rest,
        ".env.example": "CRON_SECRET=\nNEW_FLAG=\n",
        ".claude/agents/security-reviewer.md": "---\nname: security-reviewer\n---\n",
      }),
    ).join("\n");
    expect(problems).toMatch(/AGENTS\.md is missing/);
    expect(problems).toMatch(/NEW_FLAG/);
    expect(problems).toMatch(/CLAUDE\.md: security-reviewer is not listed/);
  });

  it("passes on this repository", () => {
    root = "";
    expect(checkRepository(path.resolve(import.meta.dirname, ".."))).toEqual([]);
  });
});
