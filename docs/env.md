# Environment variables

| Variable | Used by | Notes |
|---|---|---|
| `API_PORT` | api | Default 3000 |
| `API_CORS_ORIGINS` | api | Comma-separated browser origins. Add Netlify preview origins on staging |
| `SUPABASE_URL` | api | Dev: `http://127.0.0.1:54321` |
| `SUPABASE_SERVICE_ROLE_KEY` | api | Server only. Never ship to a browser. It opens Auth and Storage, but none of the tables in `public` |
| `SUPABASE_ANON_KEY` | clients | Public key |
| `DATABASE_URL` | tooling | Dev: port 54322 |

Local demo values are in `docker/dev/dev.env`. They work only against the dev compose stack
(`pnpm dev:db`) and must never be used elsewhere.
Copy `.env.example` to `.env` and fill it in. `.env` files are git-ignored.

## Dashboard

The dashboard has no runtime config. The Supabase URL and public key are compiled into the bundle.

| Build | Command | Values come from |
|---|---|---|
| Local (`pnpm dev`, `pnpm build`, `pnpm verify`) | default | `apps/dashboard/src/environments/environment.ts` (local demo values, committed) |
| Deploy (staging, production, custom) | `pnpm turbo run build:deploy --filter=@fnara/dashboard` | `SUPABASE_URL` and `SUPABASE_ANON_KEY` environment variables |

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
| Enterprise image | `docker/docker-compose.yml` | none: build args `SUPABASE_URL`, `SUPABASE_ANON_KEY` | The customer's Supabase |

Set `SUPABASE_URL` and `SUPABASE_ANON_KEY` as variables in each GitHub environment (Settings, Environments).
The staging Supabase project must also allow the preview URLs under Authentication, URL configuration
(redirect URLs), or email confirmation links from previews will be rejected.

To try a deploy build locally:

```sh
SUPABASE_URL=https://<project>.supabase.co SUPABASE_ANON_KEY=<public key> pnpm turbo run build:deploy --filter=@fnara/dashboard
```
