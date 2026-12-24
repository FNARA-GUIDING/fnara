# Environment variables

| Variable | Used by | Notes |
|---|---|---|
| `API_PORT` | api | Default 3000 |
| `API_CORS_ORIGINS` | api | Comma-separated browser origins. The first is the dashboard's main address: invitation emails and the RSS feed of the updates page link to it. Add Netlify preview origins on staging, after it |
| `API_DATABASE_URL` | api | Required. Signs in as `fnara_api`, see [below](#the-apis-database-role). The API refuses to start as an administrator (`postgres`, `supabase_admin`) |
| `SUPABASE_URL` | api | Required. Dev: `http://127.0.0.1:54321`. Access tokens must come from `<SUPABASE_URL>/auth/v1` |
| `SUPABASE_JWT_SECRET` | api | Set it only when Supabase Auth signs tokens with a shared secret (HS256), like the local stack. Unset: the API reads the public keys of `SUPABASE_URL` |
| `API_SECRETS_KEY` | api | 32 random bytes in base64 (`openssl rand -base64 32`). Encrypts the signing secrets of projects; without it, no project can have one. Keep it: with another key, existing signing secrets cannot be read and must be replaced |
| `API_PROXY_HOPS` | api | Default 0. How many proxies (load balancer, CDN) stand between the caller and the API. The rate limit per address needs it: too low and everyone seems to share one address, too high and callers can make one up |
| `API_EMAIL` | api | `log` writes emails to the log, with invitation links that let people in: for development only, set in `docker/dev/dev.env`. Unset: sending fails with a clear message, because no email provider is set up yet |
| `NODE_ENV` | api | `production` (set in the Docker image) prints logs as JSON |
| `SUPABASE_SERVICE_ROLE_KEY` | api | Opens Storage, for pictures and release files. Unset: the API starts with a warning, answers 503 to uploads and publishing, and builds no releases. Server only, never ship to a browser. It also opens Auth, but none of the tables in `public` |
| `SUPABASE_ANON_KEY` | clients | Public key |
| `API_URL` | deploy builds of the dashboard | The `https` address of the API, like `https://api.example.com`. Local builds use `http://localhost:3000` |
| `DATABASE_URL` | tooling and tests | The administrator (`postgres`). The API never reads it. Dev: port 54322 |

Local demo values are in `docker/dev/dev.env`. They work only against the dev compose stack
(`pnpm dev:db`) and must never be used elsewhere.
Copy `.env.example` to `.env` and fill it in. `.env` files are git-ignored.

`pnpm dev` starts the API with `docker/dev/dev.env`, so it needs no `.env`. Values in `apps/api/.env` win over that file.
Outside `pnpm dev`, the API stops at start when a required variable is missing.

## The API's database role

The API signs in to Postgres as `fnara_api`. It reads and writes rows in `public`, and cannot create tables or open `auth`.
A migration creates the role without a password, so it cannot sign in until someone sets one:

| Where | Password |
|---|---|
| Local | Set by `supabase/seed.sql` on every `pnpm dev:db` |
| Staging, production, Enterprise | Once, after the migrations ran and before the API starts: run `alter role fnara_api login password '<long random password>';` as `postgres`, and store the address as a secret |

- Encode special characters in the password: `@` is `%40`, `#` is `%23`, `/` is `%2F`, `?` is `%3F`.
- Hosted Supabase: use the direct connection. On hosts without IPv6, use the session pooler (port 5432) with the user `fnara_api.<project ref>`.
- Outside the local stack, add `?sslmode=verify-full&sslrootcert=/path/to/ca.crt`. Hosted Supabase has its own certificate
  authority: download the file under Database, Settings. Without `sslmode`, the connection is not encrypted.
- To change the password, run the same statement again and restart the API with the new address.

Set `SUPABASE_JWT_SECRET` in a hosted project only if its JWT keys page still shows the legacy secret as the one in use.
A self-hosted Supabase Auth must set `GOTRUE_JWT_ISSUER` to `<SUPABASE_URL>/auth/v1`, or every token is refused.
The log says why a sign-in was refused: a wrong issuer is `ERR_JWT_CLAIM_VALIDATION_FAILED iss`.

## How long events are kept

A nightly database job deletes old months. How many it keeps, next to the running one, is `event_months_kept` in the table `settings`.
It starts at 13. Each database has its own, so staging and production can differ. To change it, run as `postgres`:

```sql
update public.settings set event_months_kept = 24;    -- keep 24 months
update public.settings set event_months_kept = null;  -- keep everything
```

The next night uses the new number. A smaller number deletes events for good. The API has no access to this table.
Results do not need the events: they come from summaries, which stay. Deleting a person or a project deletes theirs too.

## Dashboard

The dashboard has no runtime config. The Supabase URL, its public key and the address of the API are compiled into the bundle.

| Build | Command | Values come from |
|---|---|---|
| Local (`pnpm dev`, `pnpm build`, `pnpm verify`) | default | `apps/dashboard/src/environments/environment.ts` (local demo values, committed) |
| Deploy (staging, production, custom) | `pnpm turbo run build:deploy --filter=@fnara/dashboard` | `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `API_URL` environment variables |

`build:deploy` runs `scripts/write-dashboard-env.mjs`, which writes the git-ignored
`environment.deploy.ts`, and then builds with the `deploy` Angular configuration, which swaps that file in for
`environment.ts`. It stops with an error if a value is missing, is not an `https` URL, points at localhost,
or looks like a service-role/secret key. A deploy build can therefore never ship the local dev values.

The anon key (also called the publishable key, `sb_publishable_…`) is public by design, so GitHub **variables** are
fine. Never use the service-role key here.

| Where | Workflow | GitHub environment | Points at |
|---|---|---|---|
| PR previews | `deploy-dashboard.yml` | `staging` | Staging Supabase project |
| Production | `release.yml` (publish step) | `production` | Production Supabase project |
| Enterprise image | `docker/docker-compose.yml` | none: build args `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `API_URL` | The customer's Supabase and API |

Set `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `API_URL` as variables in each GitHub environment (Settings, Environments).
The API must list the dashboard's address in `API_CORS_ORIGINS`, or the dashboard says that it cannot reach the server.
The staging Supabase project must also allow the preview URLs under Authentication, URL configuration
(redirect URLs), or email confirmation links from previews will be rejected.
Every hosted project, production too, needs `<dashboard address>/reset-password` in that list as well. Without it, the link of
"Forgot your password?" opens the Site URL: people are signed in, but not asked for a new password.

To try a deploy build locally:

```sh
SUPABASE_URL=https://<project>.supabase.co SUPABASE_ANON_KEY=<public key> API_URL=https://<api> pnpm turbo run build:deploy --filter=@fnara/dashboard
```
