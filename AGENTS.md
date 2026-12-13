# AGENTS.md

Instructions for AI coding agents working on ClinicFlow ([agents.md](https://agents.md) format).

**Read [`CLAUDE.md`](CLAUDE.md) before you change anything.** It is the single source of truth for this
repository's stack, commands, conventions and non-negotiable security rules, and applies to every agent, not only
Claude Code. This file only points there so the two never drift apart: add or change rules in `CLAUDE.md`.

## Quick start

- Setup and environment variables: [`README.md`](README.md#run-locally) and [`.env.example`](.env.example).
- Before you finish: `npm run verify` (Biome, tsc, Vitest, i18n, dependency and docs checks) and, for `assistant/` changes,
  `.venv/bin/ruff check . && npm run test:py`.
- Definition of done: update `README.md`, `CLAUDE.md` and this file in the same PR when the change affects them
  (see [`CLAUDE.md`](CLAUDE.md#definition-of-done); `npm run docs:check` and the `Docs` CI check enforce it).
- Never read or write `.env` files or real keys, and use only fictitious data.

## Claude Code specifics

The hooks in `.claude/settings.json`, the subagents in `.claude/agents/` and the skills in `.claude/skills/` are
wired into Claude Code. Other agents should follow the same steps by hand: run the fast checks before committing,
review every new migration in `db/migrations` against
[`.claude/agents/migration-reviewer.md`](.claude/agents/migration-reviewer.md), check every PR against
[`.claude/agents/security-reviewer.md`](.claude/agents/security-reviewer.md), follow
[`.claude/agents/eval-reviewer.md`](.claude/agents/eval-reviewer.md) after assistant changes, and read the matching
skill before these changes:

- demo data: [`seed-data`](.claude/skills/seed-data/SKILL.md)
- a new assistant tool: [`add-assistant-tool`](.claude/skills/add-assistant-tool/SKILL.md)
- an assistant eval case: [`add-eval-case`](.claude/skills/add-eval-case/SKILL.md)
- UI text: [`add-translation`](.claude/skills/add-translation/SKILL.md)
- a dependency: [`bump-dependency`](.claude/skills/bump-dependency/SKILL.md)

The read-only demo tools in `.mcp.json` work with any MCP client.
