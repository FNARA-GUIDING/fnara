# Fnara

Fnara is a monorepo: an Angular dashboard, a NestJS API, an embeddable SDK and studio, and the shared contracts between them.

| Part | Path | What it is |
|---|---|---|
| Dashboard | `apps/dashboard` | The web app people sign in to (Angular) |
| API | `apps/api` | Backend service (NestJS) |
| SDK | `apps/sdk` | Small script embedded in customer sites (15 KB budget) |
| Studio | `apps/studio` | Editor UI the SDK loads on demand |
| Demo site | `apps/demo` | A small website to try the SDK on, and the browser tests |
| Contracts | `packages/contracts` | Shared types (Zod schemas live in `@fnara/contracts/schemas`, an example release in `@fnara/contracts/fixtures/release.json`) |
| Targeting | `packages/targeting` | Decides who sees which guide, and when. Used by the SDK and the API (shared test cases in `@fnara/targeting/cases`) |
| UI primitives | `packages/ui-primitives` | Shadow DOM helpers, used only by the SDK and studio |
| Database | `supabase/` | Migrations and seed data |
| Local stack | `docker/` | Local Supabase (Postgres, Auth, REST, Storage, Studio) and the Enterprise template |

## Tech stack

- **Dashboard:** Angular 21 (standalone components, signals), PrimeNG 21, Tailwind CSS 4. Light theme only, black on white.
- **API:** NestJS 12, Zod 4, `pg` for Postgres, `jose` for access tokens.
- **SDK and studio:** plain TypeScript bundled with esbuild. No third-party runtime packages.
- **Data and auth:** Supabase (Postgres, GoTrue auth, PostgREST, Storage). Email and password sign-in for now.
- **Tooling:** pnpm 12 workspaces, Turborepo 2, TypeScript 6, Vitest, ESLint.
- **Hosting and CI:** Netlify for the dashboard, GitHub Actions for checks, previews, database deploys and releases.

Version limits that matter: do not upgrade **PrimeNG past 21** (v22 needs a commercial licence) or **TypeScript past 6** (Angular 21 does not accept 7).

## First-time setup

You need **Node 24**, **Docker Desktop** (running), and **pnpm 12** via corepack.

```sh
corepack enable
git clone <repo-url> fnara && cd fnara
pnpm install
pnpm dev:db      # starts local Supabase, applies migrations and seed data
pnpm dev         # dashboard on :4200, API on :3000 and demo site on :4300
```

Check that it worked:

1. `pnpm dev:db` ends with **"Local Supabase is ready."** If it fails, it prints the reason (see [Troubleshooting](#troubleshooting)).
2. Open http://localhost:4200. You are sent to the sign-in page.
3. Sign in with the seeded dev account: **`dev@fnara.local`** / **`password123`**. You land in the workspace **Demo project**.
4. Optional: open Studio at http://127.0.0.1:54323. The `public` schema shows about 30 tables, such as `projects`, `content_items`, `flows` and `events_2026_12` (one `events_` table per month). `flows` holds six demo flows, one of each type.

The dev account exists only in local databases. You can also sign up with any email, because email confirmation is off locally.

## Daily workflow

| I want to | Run |
|---|---|
| Start working | `pnpm dev:db` (once per session, Docker running), then `pnpm dev` |
| Stop the database, keep the data | `pnpm dev:db:stop` |
| Start the database from scratch (wipes local data) | `pnpm dev:db:reset` |
| Check everything before a PR (same as CI) | `pnpm verify` |
| Test the database: rights, isolation, migrations (needs `pnpm dev:db`) | `pnpm test:db` |
| Test the API with real sign-ins (needs `pnpm dev:db`) | `pnpm test:api` |
| Test the dashboard and the built SDK in Chromium (first time: `pnpm --filter @fnara/demo exec playwright install chromium`) | `pnpm test:browser` |
| Run one check | `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` |
| Work on one package only | `pnpm turbo run test --filter=@fnara/dashboard` |

`pnpm dev:db` is safe to re-run. It applies any new migration you pulled from git and re-applies the seed.
The dashboard and API start without the database, but anything that talks to Supabase needs `pnpm dev:db` first.
`pnpm dev` gives the API the local values from `docker/dev/dev.env`. To change some, put them in `apps/api/.env`.

Local addresses: dashboard http://localhost:4200, API http://localhost:3000, demo site http://localhost:4300, Supabase gateway http://127.0.0.1:54321, Studio http://127.0.0.1:54323, Postgres port 54322.

The demo site (`apps/demo`) uses the example release from `packages/contracts/fixtures`, not the database. After a change in `apps/sdk`,
run `pnpm turbo run build --filter=@fnara/sdk` and reload the page. `DEMO_PORT` moves the site to another port.
Its `/strict` page shows what a site with a content security policy has to allow: the nonce on the snippet, the CDN and the API in `connect-src`,
the address of the guide pictures in `img-src`, and `https://www.youtube-nocookie.com` in `frame-src` when a guide has a video.

The local demo keys are in `docker/dev/dev.env`. They work only against the local stack. `npx supabase start` is an alternative to `pnpm dev:db` (same ports, run only one).

## Environments

| | Local | Staging | Production |
|---|---|---|---|
| Dashboard | http://localhost:4200 | https://fnara.aymkh.tn, and a preview for every PR (`pr-<number>--fnara.netlify.app`) | Published by the manual Release workflow |
| Supabase | Docker stack (`pnpm dev:db`) | Staging cloud project (migrations applied when `main` changes them) | Production cloud project (migrations applied by the Release workflow) |
| How the dashboard gets its Supabase URL and key | `apps/dashboard/src/environments/environment.ts` (local demo values, committed) | Build-time, from the `staging` GitHub environment | Build-time, from the `production` GitHub environment |

The dashboard has no runtime config: the Supabase URL and public key are compiled in by `pnpm turbo run build:deploy --filter=@fnara/dashboard`,
which refuses to build without them. Details, and how to try a deploy build locally, are in [`docs/env.md`](docs/env.md).
The seeded dev account is described in [`docs/dev-account.md`](docs/dev-account.md).

## Making a change

1. Branch from `main`: `feat/...`, `fix/...` or `chore/...`. Branch naming, PR size, changelog and release rules are in [`CONTRIBUTING.md`](CONTRIBUTING.md).
2. Run `pnpm verify` before pushing. CI runs the same checks.
3. Add a line under `## [Unreleased]` in `CHANGELOG.md` for anything users can see.
4. Database changes are **new** timestamped files in `supabase/migrations/`. Never edit a migration that has been applied. Run `pnpm test:db` after `pnpm dev:db`. How the tables fit together is in [`.ai/plan.md`](.ai/plan.md#database).

Rules most likely to catch you out (full list in [`AGENTS.md`](AGENTS.md)):

- `apps/sdk` and `apps/studio` may import only `@fnara/contracts` (types) and `@fnara/ui-primitives`, and the SDK also `@fnara/targeting`. No Zod, no third-party packages. `pnpm check:boundaries` enforces it.
- Angular components keep their template in a separate `.html` file (`templateUrl`), not inline.
- Never commit `.env` files. Do not bump the version, tag or deploy by hand.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `dev:db: Docker is not running` | Start Docker Desktop, then run `pnpm dev:db` again |
| `dev:db` says the stack did not start | A port is probably taken (54321 to 54323). Stop the other Supabase or Docker project using it |
| `dev:db` says migrations or seed failed | Read the log it prints. On Windows, an old clone may hold Windows line endings in container scripts: run `git checkout HEAD -- docker supabase` (with no local edits there), then `pnpm dev:db` again |
| Studio shows no tables | The migrations did not apply. Run `pnpm dev:db` and read the output. If it still fails, `pnpm dev:db:reset` |
| Cannot sign in as `dev@fnara.local` | Your database predates the seed. Run `pnpm dev:db:reset` |
| Dashboard shows a blank page or hangs on load | The local Supabase is not running (`pnpm dev:db`), or the browser holds an old session from another Supabase. Hard reload, or clear site data for localhost:4200 |
| The API answers 503 `unavailable`, and its log says that authentication failed for `fnara_api` | Your database predates that role. Run `pnpm dev:db` |
| `pnpm dev` ignores a package you just installed | Stop it and run `pnpm dev` again |
| `pnpm` is the wrong version or missing | `corepack enable`, then retry |

## CI and deployments

| Workflow | When it runs | What it does |
|---|---|---|
| **CI** | Every PR, and every push to `main` | Boundaries, lint, typecheck, test, build (changed packages only), SDK size. A second job runs `pnpm test:browser` |
| **Database tests** | PRs and pushes to `main` or `dev` that touch `supabase/`, `docker/`, `apps/api/`, `packages/contracts/` or the scripts behind them | Starts the local stack and runs `pnpm test:db` and `pnpm test:api` |
| **Deploy dashboard** | PRs that touch `apps/dashboard`, `apps/sdk`, `packages/` or the lockfile | Builds a preview on Netlify against **staging** Supabase and comments the URL on the PR. Never touches production |
| **Deploy database** | Push to `main` that changes `supabase/migrations/**`, or run manually | Applies the migrations to the staging Supabase project |
| **Release** | Manual only (Actions tab, on `main`) | Picks patch, minor or major, folds `CHANGELOG.md`, verifies, applies the migrations to the **production** Supabase project, builds with the production config, publishes the dashboard to Netlify, tags and creates a GitHub Release. A dry run only lists the migrations that would be applied |

Merging to `main` does **not** publish the dashboard. Only the Release workflow does.

GitHub setup (maintainers):

- Repository secrets: `NETLIFY_AUTH_TOKEN`, `NETLIFY_SITE_ID`.
- `staging` environment: secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_ID`, and **variables** `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `API_URL`.
- `production` environment: **variables** `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `API_URL`, and secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_ID`. The Release fails, even as a dry run, if any of them is missing.
- The URL and public (anon or publishable) key are public by design, so they are variables, not secrets. Never use the service-role key for them.
- In the staging Supabase project, Authentication, URL configuration must list the app addresses (`https://fnara.aymkh.tn/**`, `https://pr-*--fnara.netlify.app/**`), or email confirmation links are rejected.

## More

- [`docs/env.md`](docs/env.md): environment variables and how deploy builds get their config.
- [`docs/dev-account.md`](docs/dev-account.md): the seeded local account.
- [`.ai/plan.md`](.ai/plan.md): design decisions and the repository plan.
- [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`AGENTS.md`](AGENTS.md): contribution and project rules.
