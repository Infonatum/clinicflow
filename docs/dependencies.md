# Dependencies

Policy (spec §7a): every dependency is pinned to an exact version, the latest stable release at the time
it was checked, with no known security advisories. Transitive versions are locked by `package-lock.json`
and by the hashed `requirements.txt` / `requirements-dev.txt`. CI runs `npm audit` and `pip-audit` on every
push, and Dependabot proposes updates weekly. A bump is merged only with a clean audit and green tests.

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

Development (`requirements-dev.in`, locked in `requirements-dev.txt`): uvicorn 0.56.0, pytest 9.2.0,
ruff 0.17.7, pyyaml 6.0.4, httpx 0.29.0, mcp 2.3.0, pip-audit 2.10.1.

Regenerate the locks with `uv pip compile` (commands at the top of each `.in` file).

## Models and external services

- Claude model: `claude-opus-5-5` (env `ASSISTANT_MODEL`), with server-side refusal fallbacks enabled.
- Stripe: test mode only. Postgres: Neon in production, local Postgres in development.
