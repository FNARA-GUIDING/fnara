# Contributing

1. Branch from `main`: `feat/...`, `fix/...`, `chore/...`.
2. Keep PRs small. Fill in the PR template.
3. Before pushing run: `pnpm verify` (same checks as CI).
4. Respect package boundaries (see `AGENTS.md`). CI runs `pnpm check:boundaries` and `pnpm check:size`.
5. Database changes go in `supabase/migrations/` as new timestamped files. Never edit an applied migration.
