# Dependencies

Policy (spec §7a): every dependency is pinned to an exact version, the latest stable release at the time
it was checked, with no known security advisories. Transitive versions are locked by `package-lock.json`
and by the hashed `requirements.txt` / `requirements-dev.txt`. The CI `security` job runs `npm audit`, `pip-audit`,
bandit, a gitleaks scan of the full git history and `node scripts/check-deps.ts` on every push, and Dependabot proposes updates weekly. A bump is merged only with a clean audit and green tests.

Last full check: **2026-12-12** (npm registry `latest` tag, npm bulk advisory API, `npm audit`,
`pip-audit --require-hashes`, PyPI vulnerability data). Result: 0 known vulnerabilities.

## JavaScript (Node >= 22.12)

| Package                           | Version         | Role                                                                                               |
| --------------------------------- | --------------- | -------------------------------------------------------------------------------------------------- |
| next                              | 16.5.1          | Framework. **Security release for 16.5.x scheduled 2026-12-15: upgrade before the public deploy.** |
| react, react-dom                  | 19.3.1          | UI                                                                                                 |
| better-auth                       | 1.7.30          | Auth (email + password). Pinned on purpose; bump only after reading its advisories and changelog   |
| drizzle-orm                       | 0.45.4          | ORM                                                                                                |
| postgres                          | 4.3.0           | Postgres driver                                                                                    |
| next-intl                         | 4.17.2          | i18n (en, pt)                                                                                      |
| stripe                            | 23.3.0          | Stripe API (test mode)                                                                             |
| zod                               | 4.6.7           | Validation                                                                                         |
| lucide-react                      | 1.91.0          | Icons                                                                                              |
| server-only                       | 0.0.1           | Guards server modules                                                                              |
| typescript                        | 7.0.2           | Types (dev)                                                                                        |
| @types/node                       | 24.19.5         | Node types (dev)                                                                                   |
| @types/react / @types/react-dom   | 19.3.3 / 19.3.0 | React types (dev)                                                                                  |
| tailwindcss, @tailwindcss/postcss | 4.3.5           | Styles (dev)                                                                                       |
| @biomejs/biome                    | 2.6.11          | Lint and format (dev)                                                                              |
| vitest                            | 5.1.2           | Tests (dev)                                                                                        |
| drizzle-kit                       | 0.31.11         | Migrations (dev)                                                                                   |
| tsx                               | 4.23.15         | Scripts (dev)                                                                                      |
| @faker-js/faker                   | 10.6.0          | Fictitious demo data (dev)                                                                         |

Override: `esbuild` is forced to 0.28.2 under `drizzle-kit` and `@esbuild-kit/core-utils`, which otherwise
pull an esbuild version with a known moderate advisory (dev server CORS).

## Python 3.12 (assistant service)

Runtime (`requirements.in`, locked with hashes in `requirements.txt`):

| Package         | Version |
| --------------- | ------- |
| fastapi         | 0.168.0 |
| pydantic        | 2.14.4  |
| anthropic       | 2.20.0  |
| psycopg[binary] | 3.3.10  |

Development (`requirements-dev.in`, locked with hashes in `requirements-dev.txt`):

| Package   | Version | Role                                                                  |
| --------- | ------- | --------------------------------------------------------------------- |
| uvicorn   | 0.56.0  | Dev server                                                            |
| pytest    | 9.2.0   | Tests                                                                 |
| ruff      | 0.17.7  | Lint and format                                                       |
| pyyaml    | 6.0.4   | Eval case files                                                       |
| httpx     | 0.29.0  | Test client                                                           |
| mcp       | 2.3.0   | `clinicflow-demo` MCP server                                          |
| pip-audit | 2.10.1  | Advisory scan                                                         |
| bandit    | 1.9.4   | Static analysis (added 2026-12-13: latest release, `pip-audit` clean) |

## CI tools outside the lock files

- gitleaks 8.30.1 (latest release on 2026-12-13), run from its official image
  `ghcr.io/gitleaks/gitleaks` pinned by digest
  `sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f` in `.github/workflows/ci.yml`.
  Dependabot does not track `docker run` images: bump it by hand (new tag and digest).
- Postgres 18 with pgvector 0.8.7 for the test database: service image `pgvector/pgvector:0.8.7-pg18` pinned by
  digest `sha256:38681dc6eaf55308e2a4c6de392d131652dcfac70e1263e35cd9b5ea3fe39782` in `.github/workflows/ci.yml` and
  `evals.yml` (added 2026-12-13). pgvector 1.0.0 is out, but 0.8.7 is the version Neon runs in production, so CI
  tests what production has. Bump it together with Neon.

`scripts/check-deps.ts` fails CI when a `package.json` dependency, devDependency or override is not an exact
stable version, a `requirements*.in` entry is not `==`-pinned or differs from its hashed `requirements*.txt`, a
lock line has no `--hash`, or a direct dependency is missing from the tables above or listed with another version.
So a bump updates the manifest, the lock and this file in the same PR. Run it locally with
`npm run deps:check`.

Regenerate the locks with `uv pip compile` (commands at the top of each `.in` file).

## Models and external services

- Claude model: `claude-opus-5-5` (env `ASSISTANT_MODEL`), with server-side refusal fallbacks enabled.
- Stripe: test mode only. Postgres: Neon in production, local Postgres in development.
