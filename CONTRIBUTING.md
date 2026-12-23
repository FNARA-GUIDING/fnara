# Contributing

1. Branch from `main`: `feat/...`, `fix/...`, `chore/...`.
2. Keep PRs small. Fill in the PR template.
3. Before pushing run: `pnpm verify` (same checks as CI).
4. Respect package boundaries (see `AGENTS.md`). CI runs `pnpm check:boundaries` and `pnpm check:size`.
5. Database changes go in `supabase/migrations/` as new timestamped files. Never edit an applied migration.
   Run `pnpm dev:db` and `pnpm test:db`. A new table also needs `grant select, insert, update, delete on <table> to fnara_api;`
   and a row in `TWO_PROJECTS` in `supabase/tests/helpers.mjs`.

## Changelog and releases
- Every PR that changes behaviour adds a bullet under `## [Unreleased]` in `CHANGELOG.md` (Added, Changed, Fixed...).
- Releases are manual: Actions tab, **Release**, **Run workflow** on `main`, pick `patch`, `minor` or `major`.
  It folds Unreleased into a dated entry, bumps the root version, runs `pnpm verify`, applies the new migrations to the production Supabase project, publishes the dashboard to Netlify,
  then commits, tags `vX.Y.Z` and creates a GitHub Release. Tick **Dry run** first to see the notes and the pending migrations without publishing or changing anything.
- Merging to `main` does not publish anything. Only PR previews and the Release workflow deploy the dashboard.
- Preview locally: `pnpm release --bump minor --dry-run`.
