# Dev account

The local database is seeded with a ready-made user, so you can sign in to the dashboard without signing up.

| | |
|---|---|
| Email | `dev@fnara.local` |
| Password | `password123` |

- Created by `supabase/seed.sql`, which runs on every `pnpm dev:db` (or `npx supabase db reset`). The seed is idempotent.
- Owner of the seeded "Demo project", which has one live flow of each type.
- Local only. Staging and production never apply `seed.sql`. Never create this account elsewhere.
- Needs `GOTRUE_JWT_AUD: authenticated` (set in `docker/docker-compose.dev.yml`), the same value the Supabase CLI and cloud use, so the account works on every route.
- The seed also fixes older local users that have an empty `aud`.
- Locked yourself out or changed the password? Reset the dev database and it is recreated.
