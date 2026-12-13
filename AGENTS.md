# AGENTS.md

Instructions for AI coding agents working on ClinicFlow ([agents.md](https://agents.md) format).

**Read [`CLAUDE.md`](CLAUDE.md) before you change anything.** It is the single source of truth for this
repository's stack, commands, conventions and non-negotiable security rules, and applies to every agent, not only
Claude Code. This file only points there so the two never drift apart: add or change rules in `CLAUDE.md`.

## Quick start

- Setup and environment variables: [`README.md`](README.md#run-locally) and [`.env.example`](.env.example).
- Before you finish: `npm run verify` (Biome, tsc, Vitest, i18n check) and, for `assistant/` changes,
  `.venv/bin/ruff check . && npm run test:py`.
- Never read or write `.env` files or real keys, and use only fictitious data.

## Claude Code specifics

The hooks in `.claude/settings.json`, the `migration-reviewer` subagent and the `seed-data` skill are wired into
Claude Code. Other agents should follow the same steps by hand: run the fast checks before committing, review
every new migration in `db/migrations` against
[`.claude/agents/migration-reviewer.md`](.claude/agents/migration-reviewer.md), and follow [`.claude/skills/seed-data/SKILL.md`](.claude/skills/seed-data/SKILL.md) when changing demo data.
The read-only demo tools in `.mcp.json` work with any MCP client.
