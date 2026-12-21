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

## Local Supabase

```sh
pnpm dev:db          # docker compose: db, auth, rest, storage, gateway, studio
pnpm dev:db:reset    # wipe volumes and start again
```

- API gateway: http://127.0.0.1:54321 (`/auth/v1`, `/rest/v1`, `/storage/v1`).
- Studio: http://127.0.0.1:54323. Postgres: 54322.
- Demo keys: `docker/dev/dev.env`. Alternative: `npx supabase start` (same ports, run only one).

## Layout

- `apps/` dashboard, api, sdk, studio.   
- `packages/` contracts, ui-primitives, tsconfig. `docker/`, `supabase/`, `docs/`.
- See `docs/env.md` for configuration and `.ai/plan.md` for design decisions.
