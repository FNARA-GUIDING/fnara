# AGENTS.md

Fnara monorepo: pnpm workspaces + Turborepo. See `.ai/plan.md` for decisions and `README.md` for commands.

## Rules
- `apps/sdk` and `apps/studio` may import only `@fnara/contracts` (types) and `@fnara/ui-primitives`.
  `apps/sdk` may also import `@fnara/targeting`, but not its `/cases` (test data).
  No Zod, no third-party runtime packages, no Node built-ins, no apps. The studio is loaded by script injection.
- `@fnara/contracts` root entry is types only. Zod lives in `@fnara/contracts/schemas`.
- `@fnara/targeting` ships inside the SDK and runs in the API: it imports only `@fnara/contracts`, and has no DOM or Node access.
- `ui-primitives` is used only by sdk and studio.
- SDK budget: 15 KB minified and gzipped (`pnpm check:size`).
- Do not upgrade PrimeNG past 21 (v22 needs a commercial licence) or TypeScript past 6 (Angular 21).
- Never commit `.env` files. Dev Supabase keys in `docker/dev` are demo values only.
- No business logic in the scaffold.
- Angular components keep the template in a separate `.html` file (`templateUrl`), next to the `.ts`. No inline `template:`.
- No catch-all `types.ts`. Keep a type next to the code that uses it (`<feature>.types.ts` once a feature has several). Types shared by the dashboard and API go in `@fnara/contracts`.

## Verify
`pnpm verify` (boundaries, lint, typecheck, test, build, size)

## Git
- Never commit, push or open PRs unless the user explicitly asks in that message. Leave changes in the working tree.

## Releases
- Add a line under `## [Unreleased]` in `CHANGELOG.md` for user-visible changes. Never edit released sections.
- Releases are cut only by the manual Release workflow (`scripts/release.mjs`). Do not bump the version, tag or deploy by hand.
