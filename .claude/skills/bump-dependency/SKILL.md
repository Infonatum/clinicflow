---

name: bump-dependency
description: Add, upgrade or replace a ClinicFlow dependency (npm, Python, or the gitleaks CI image) under the project's security rule - exact pin, latest stable release, no known advisories, clean npm audit and pip-audit, recorded in docs/dependencies.md. Use for any package.json or requirements*.in change, Dependabot follow-ups, and the Next.js security upgrade.
---

# Bumping a dependency

Security rule (non-negotiable): every dependency is pinned to an **exact** version that is the **latest stable**
release when checked, with **no known advisories**, and is recorded in `docs/dependencies.md`. Python locks carry
hashes. A bump merges only with a clean audit and green CI (`web`, `assistant`, `security`).

## Before choosing a version

- Latest stable: `npm view <pkg> dist-tags.latest` and `npm view <pkg> time --json | tail` (npm), or
  `https://pypi.org/pypi/<pkg>/json` `info.version` (Python). No prereleases, canaries or release candidates.
- Advisories for that exact version must be none: query OSV
  (`curl -s https://api.osv.dev/v1/query -d '{"package":{"name":"<pkg>","ecosystem":"npm"},"version":"<version>"}'`,
  ecosystem `PyPI` for Python) or the GitHub advisory database
  (`gh api -X GET advisories -f ecosystem=npm -f affects=<pkg>@<version>`, where the session allows it). Skim the
  changelog for breaking changes and security notes.
- `better-auth` and `next` get extra care: read their release notes and advisories. `better-auth` stays on core
  email + password with only the `nextCookies` plugin.
- A new package needs a reason the existing stack cannot cover. Prefer none (the Turnstile captcha has no package).

## npm

1. `npm install <pkg>@<version>` (`-D` for dev). `.npmrc` already sets `save-exact` and `ignore-scripts`: keep the
   version in `package.json` without `^` or `~`.
2. `npm audit --audit-level=low` must report 0. If a transitive package is vulnerable, add an `overrides` entry to
   `package.json` and document it under "Override" in `docs/dependencies.md`; do not use `npm audit fix --force`.
3. `npm run verify`, then `npm run build` for framework bumps (`next`, `react`, `next-intl`, `tailwindcss`).
   `next dev` may append a block to `AGENTS.md`: do not commit it.

## Python (assistant service)

1. Edit the exact `==` pin in `requirements.in` (runtime) or `requirements-dev.in` (dev and tooling).
2. Regenerate the hashed locks with the commands at the top of each `.in` file, runtime first:
   `uv pip compile requirements.in --python-version 3.12 --generate-hashes -o requirements.txt`, then
   `uv pip compile requirements-dev.in --python-version 3.12 --generate-hashes -o requirements-dev.txt`.
3. `.venv/bin/pip install --require-hashes -r requirements-dev.txt`, then
   `.venv/bin/pip-audit -r requirements-dev.txt --require-hashes --disable-pip` must find nothing.
4. `.venv/bin/ruff check . && npm run test:py`; for `anthropic`, also the evals if a key is available.

## gitleaks (CI image)

Dependabot does not track it. Take the new release tag, resolve its digest, and update the `@sha256:` pin in
`.github/workflows/ci.yml` and the version and digest in `docs/dependencies.md`.

## Record it

In `docs/dependencies.md`: update the version in the table (or add a row with its role), the "Last full check"
date and sources, and any override. Then `npm run deps:check` must pass: CI runs it in `security` and fails on
a loose pin, a stale lock or a version that differs from this file. Use one PR per bump with a Conventional Commits title such as
`chore(deps): bump next to 16.5.2` (or `fix(deps): ...` for a security fix), on a branch like
`chore/bump-next-16.5.2`, and say in the PR how latest and advisory-free were checked.
