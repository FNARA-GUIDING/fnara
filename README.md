# Fnara

Monorepo: Angular dashboard, NestJS API, embeddable SDK and studio, shared contracts.

## Requirements
Node 24 (`.nvmrc`), pnpm 12 (`corepack enable`), Docker for the local database.

## Commands

```sh
pnpm install
pnpm verify            # everything CI runs, in one command
pnpm lint | typecheck | test | build   # or one at a time
pnpm check:boundaries    # import rules for sdk/studio
pnpm check:size          # SDK size budget
```

## Run locally

```sh
pnpm dev:db   # once per session (Docker Desktop must be running): Supabase on http://127.0.0.1:54321
pnpm dev      # dashboard on http://localhost:4200 and API on http://localhost:3000, with reload
```
The dashboard and API start without the database, but anything that talks to Supabase needs `pnpm dev:db` first.

## Local Supabase

```sh
pnpm dev:db          # docker compose: db, auth, rest, storage, gateway, studio
pnpm dev:db:reset    # wipe volumes and start again
```

- API gateway: http://127.0.0.1:54321 (`/auth/v1`, `/rest/v1`, `/storage/v1`).
- Studio: http://127.0.0.1:54323. Postgres: 54322.
- Demo keys: `docker/dev/dev.env`. Alternative: `npx supabase start` (same ports, run only one).

## CI and deployments

| Workflow | When it runs | What it does |
|---|---|---|
| **CI** | Every PR, and every push to `main` | `pnpm verify` equivalent: boundaries, lint, typecheck, test, build (changed packages only), SDK size |
| **Deploy dashboard** | PRs that touch `apps/dashboard`, `packages/` or the lockfile | Builds a preview on Netlify and comments the URL on the PR. Never touches production |
| **Deploy database** | Push to `main` that changes `supabase/migrations/**`, or run manually | Applies the migrations to the staging Supabase project |
| **Release** | Manual only (Actions tab, on `main`) | Picks patch/minor/major, folds `CHANGELOG.md`, verifies, publishes the dashboard to Netlify, tags and creates a GitHub Release |

Merging to `main` does **not** publish the dashboard. Only the Release workflow does.
Add a line under `## [Unreleased]` in `CHANGELOG.md` for user-visible changes. See `CONTRIBUTING.md` for the PR and release steps.

Required GitHub secrets: `NETLIFY_AUTH_TOKEN`, `NETLIFY_SITE_ID`, and in the `staging` environment `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_ID`.

## Layout

- `apps/` dashboard, api, sdk, studio.   
- `packages/` contracts, ui-primitives, tsconfig. `docker/`, `supabase/`, `docs/`.
- See `docs/env.md` for configuration and `.ai/plan.md` for design decisions.
