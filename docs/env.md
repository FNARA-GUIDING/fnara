# Environment variables

| Variable | Used by | Notes |
|---|---|---|
| `API_PORT` | api | Default 3000 |
| `API_CORS_ORIGINS` | api | Comma-separated browser origins. Add Netlify preview origins on staging |
| `SUPABASE_URL` | api | Dev: `http://127.0.0.1:54321` |
| `SUPABASE_SERVICE_ROLE_KEY` | api | Server only. Never ship to a browser |
| `SUPABASE_ANON_KEY` | clients | Public key |
| `DATABASE_URL` | tooling | Dev: port 54322 |

Local demo values are in `docker/dev/dev.env`. They work only against the dev compose stack
(`pnpm dev:db`) and must never be used elsewhere.
Copy `.env.example` to `.env` and fill it in. `.env` files are git-ignored.
