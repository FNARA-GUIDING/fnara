# Fnara monorepo scaffold: plan

**Status:** scaffold implemented on `chore/scaffold` and verified locally (not committed). GitHub Actions and Netlify are unverified until a push.

## Goal and scope

Boilerplate for a 3-developer team: scaffolding, contracts, tooling and guardrails.
No product features or business logic.

## Decisions

| Topic | Decision |
|---|---|
| Runtime and tooling | Node 24, pnpm 12 (pinned in `packageManager`), Turborepo 2 |
| Dashboard | Angular 21 (standalone, Signals), PrimeNG 21.1.9 (MIT), Tailwind 4 |
| API | NestJS 12 |
| Language | TypeScript 6.0 (Angular 21 does not accept 7) |
| Schemas and tests | Zod 4, Vitest |
| SDK and studio build | esbuild |
| Hosting | Netlify, deployed from GitHub Actions with the Netlify CLI (free plan blocks private org repos). PR previews point at the shared staging API |

PrimeNG stays on 21 because 22 is commercially licensed and needs a licence key.
Do not upgrade it without a licensing decision.

## Directory tree

```text
fnara/
├─ .ai/plan.md
├─ .github/
│  ├─ workflows/{ci,database,release}.yml
│  ├─ ISSUE_TEMPLATE/{bug_report,feature_request}.yml
│  └─ PULL_REQUEST_TEMPLATE.md
├─ apps/
│  ├─ dashboard/            sign-in, workspaces, sidebar and top bar, shared parts
│  ├─ api/                  /health, /v1/me, sign-in, database access, errors
│  ├─ sdk/                  core (fnara.js, fnara.mjs), snippet, separately loaded files
│  ├─ studio/               fnara-studio.js stub
│  └─ demo/                 website to try the SDK on, Playwright tests
├─ packages/
│  ├─ contracts/            types; /schemas holds Zod
│  ├─ targeting/            who sees which guide, and when
│  ├─ ui-primitives/        Shadow DOM and token helpers
│  └─ tsconfig/             base, strict app, strict SDK
├─ docker/
│  ├─ api.Dockerfile
│  ├─ dashboard.Dockerfile
│  ├─ nginx.conf
│  ├─ docker-compose.yml        single-tenant Enterprise template
│  ├─ docker-compose.dev.yml    local Supabase for developers
│  └─ dev/                      gateway config, roles.sql, migration script, env defaults
├─ supabase/                config.toml, seed.sql, migrations/, tests/
├─ scripts/                 check-boundaries.mjs, check-size.mjs, release.mjs
├─ docs/env.md, docs/publishing.md
├─ turbo.json, pnpm-workspace.yaml, package.json, eslint.config.mjs
├─ CHANGELOG.md, .env.example, .nvmrc, .dockerignore
└─ AGENTS.md, CONTRIBUTING.md, README.md
```

Each app also gets its own `.env.example` or env notes.

## Contracts and boundaries

- `@fnara/contracts`: types only, no runtime dependencies. Covers the six flow types, blocks,
  targeting, ranked selectors, the release and its pointer, and batched events.
- `@fnara/contracts/schemas`: Zod schemas for the same shapes. A type-level test keeps
  the schemas and types in step.
- `@fnara/contracts/fixtures/release.json` (and `pointer.json`): a full example release for work without the API.
  In `sdk` and `studio`, only test files may import it.
- `@fnara/targeting`: pure functions that decide who sees which guide, and why not. The SDK runs them in the browser, the API
  for the person check. `@fnara/targeting/cases` holds inputs with their answers: the tests of the package, the SDK and the API run them all.
- `sdk` and `studio` may import only `@fnara/contracts` and `@fnara/ui-primitives`. `sdk` may also import `@fnara/targeting`,
  which itself imports only `@fnara/contracts`.
  They may not import `@fnara/contracts/schemas`, any app, or any third-party runtime package.
- `ui-primitives` is used only by `sdk` and `studio`.
- Enforced by ESLint and by `scripts/check-boundaries.mjs` in CI.
- `sdk` size budget: 15 KB minified and gzipped for the core. Each guide type is a separate file,
  loaded when a page needs it, with its own budget. The tour file is loaded as soon as the release holds a tour.
  All checked by `scripts/check-size.mjs`. A bundled SDK needs `filesUrl` for them.
- `sdk` loads `studio` at runtime by injecting a script, never by static import.
- Preview: `fnara-preview.js` (`FnaraPreview.show`, input `PreviewInput`) draws one tour step for the dashboard, with `tour-card.ts` like the
  player. The core never loads it, and it has its own budget. It takes no focus, sends and stores nothing, and accepts unfinished drafts.
- Shadow roots: `#fnara-overlay-root` and `#fnara-banner-root`. Styles go in with `addStyles`, never as a `<style>` element or a
  `style` attribute, and nothing is built with `innerHTML`: both break on sites with a strict content security policy.
- Announcements: the message uses the overlay root, the banner the banner root. A banner that pushes puts a border on `html` and
  moves what the site fixed at that edge (`apps/sdk/src/push.ts`), and puts everything back when it goes.
- Hotspots: `localStorage` holds which ones were opened (`apps/sdk/src/opened.ts`), until all were opened or someone else signs in.
  Beacons are placed once per frame, reading everything before writing. Elements are looked for at most every 200 ms.
  An element inside a native modal dialog or popover of the site gets no beacon: the browser draws those above everything else.
- Checklists: the core ticks items off (`apps/sdk/src/checklist-items.ts`), because an event can come before the list shows. Items
  finished before the first showing are reported when it shows. A button in a corner has `data-corner` (`corner.ts`).
- Resource center: `fnara-resource-center.js` is only the button, always the lowest in its corner, and `fnara-resource-panel.js` is loaded when
  someone presses it. `guide_shown` means that the panel was opened. A section with nothing to show is left out (`resource-sections.ts`).
  Articles and their search data are static files, loaded when someone opens one or searches. `rich-text.ts` builds their HTML from a list of tags:
  a new tag in `RichTextBlock` needs a line there too.
  Which updates a person saw is in the same store as the opened hotspots. One older than 30 days never counts as new.
- Surveys: keep their place the same way tours do, so a reload goes on at the same question. A tour, a message and a survey
  have the class `solo`: one that comes by itself does not start over another (`isTaken` in `apps/sdk/src/layer.ts`).
- Tours: one on the page at a time. `sessionStorage` holds the steps seen in this tab, so an open tour goes on after a page load,
  for 30 minutes and until someone else signs in.
  The overlay root is a manual popover, so a page that moves or filters its body does not move the card. Browsers without
  popovers subtract the origin of the body instead. The layer undoes the CSS `zoom` of the page, so in there a pixel is a
  pixel of the window, and the card has the same size on every site.
  The overlay root moves into an open dialog or popover of the site while a step points in there, and into an open modal
  dialog for every other step that is not modal itself: everything outside a modal one is dead, and others close when the
  focus or a press goes outside. If the focus is in there, the card does not take it.
  A page that the browser kept for its back button drops its guides and starts over from storage.
  Known limit: not when the dialog itself is inside a shadow root, or for a popover around the iframe that holds the element.

## SDK: sending and remembering

- **Events** go to `apiUrl` in batches of one person, every 5 seconds, at 50, and at once when the page is hidden or left.
  The body is a plain string, so there is no CORS preflight. Without `apiUrl` nothing is sent or stored.
- **Failures.** Network errors, timeouts, 429 and 5xx: back-off up to 5 minutes. 400 and 413: the batch is dropped.
  A 401 or 403 that the page can read stops it, for a signed person only that person. A bad key or a website that is not listed
  gets an answer without CORS headers, which looks like a network error: the back-off covers it. At most 500 events, for 7 days.
- **Leaving.** `fetch` with `keepalive`, not `sendBeacon`: a beacon says `Origin: null` under a strict referrer policy, which the API
  refuses. At most 64 KB can be under way. `sendBeacon` only where `keepalive` is missing.
- **Stored copies** go only when the API has answered. A page that is gone hears no answer, so the next one sends again: the same id
  counts once, and a lost event does not come back.
- **Storage.** One `localStorage` key for each unsent event, so tabs lose nothing. A known person is stored pseudonymously, as a
  fingerprint without id or hash, and their events wait for the same person to be identified again.
- **Limits.** What the contract would refuse is cut or left out before it is sent: long or surplus traits, and a hash that is not 64 hex digits.
- **Identify** once in a visit, or when the person or a trait changed, or (at most 3 times) while the server has not confirmed an ending. Only when this browser has no progress of the person do guides wait, at most 1 second.
  After an `identify` that failed or took longer, pages do not wait for 5 minutes.
- **Progress.** The furthest state wins. But once the server had an entry and nothing of the flow is on the way, its answer rules,
  so "Reset guide" works. A finished or dismissed guide that the server never confirmed stays so.
  A reset is followed from the person's next visit (30 minutes without activity), not from the next page: only then is the
  server asked again, and its answer counts from the next page or event. Not for people who never sign in.
- **Tabs.** A Web Lock keeps a guide that is open in one tab out of the others. Plain HTTP pages have no locks.

## Database

`supabase/migrations/20260101000000_init.sql` is the starter. The `20261223…` files build v1 on top of it, by subject:

| Subject | Tables |
|---|---|
| Access | `accounts`, `projects`, `memberships`, `invitations`, `project_languages`, `allowed_origins`, `turned_away_origins`, `project_keys`, `builder_sessions` |
| Content | `content_items`, `content_versions`, `content_translations`, `flows`, `folders`, `flow_elements`, `assets` |
| Knowledge base and updates | `collections`, `articles`, `article_feedback`, `updates_pages`, `product_updates`, `update_labels`, `product_update_labels`, `update_reactions` |
| Delivery | `releases`, `deleted_projects` (whose files are still to be removed) |
| People | `end_users`, `flow_progress`, `attribute_definitions`, `event_definitions`, `survey_responses`, `survey_answers` |
| Events | `events`, one partition per month |
| Results | `person_days`, `guide_person_days`, `daily_people`, `summaries` |

- **Closed to browsers.** Row-level security without policies, and no rights for `anon`, `authenticated` or `service_role`,
  on tables that later migrations create too. The dashboard and the SDK go through the API, which has a database role of its own:
  `fnara_api` reads and writes rows, skips row-level security, and reaches events only through the parent table.
  A migration that adds a table grants `fnara_api` its rights; `pnpm test:db` fails when it forgets.
- **One project per row.** Every foreign key between a project's tables carries `project_id`, so the database refuses a row
  that points at another project. Deleting a project removes everything under it, except its files in storage: `deleted_projects` keeps the id, and the API removes them later.
- **Drafts and versions.** A guide, article or update is a `content_items` row plus a row with the same id in `flows`, `articles`
  or `product_updates`. The draft and the versions are JSON. Versions never change, and hold their translations.
- **Events.** A daily `pg_cron` job makes the partitions three months ahead. It gives way to writers when the tables are busy. Events that fit none wait in `events_default`.
  A second daily job drops the partitions older than `settings.event_months_kept`, 13 months unless changed (docs/env.md).
- **People who sign in.** `identify` moves what the anonymous person did to the known one. The anonymous row stays with `merged_into`,
  so late events follow. Every list or count of people needs `merged_into is null`.
- **Results.** `person_days` and `guide_person_days` have one row for each person (and thing in a guide) with the days as a `datemultirange`, so counting
  people is counting rows. Triggers keep the totals per day in `daily_people`. `summaries.summed_until` says how far a project was summed.
- **Files.** Buckets `assets` and `releases`: public to read, written only by the API. `uploads` is private: a picture waits there until it is checked.

`seed.sql` adds the dev account, one demo project and one live flow of each type.

## API

`CoreModule` (`apps/api/src/core.module.ts`) applies the same rules to every route:

- **Signed in by default.** `@Public()` opens a route (`/health`, `/sdk/*` and the public updates page). The configuration picks how tokens are checked:
  a shared secret, or the public keys of Supabase Auth.
- **Project in the path.** A route about a project is `/v1/projects/:projectId/...`. That name alone turns on the membership check:
  404 for strangers, 403 for editors on `@OwnerOnly()`. Another parameter name after `projects/` fails every request.
  An id further down the path (`.../guides/:guideId`) is the handler's job: every query also filters on `project_id`.
- **Checked input.** `@Body`, `@Query` and `@Param` need a `{ schema }`. Without one the route fails every request.
  For ids use `z.guid()`: `z.uuid()` refuses the ids in the seed.
- **One error shape,** `ApiErrorBody` in the contracts. Throw `ApiError`: any other error is answered with a general message.
- **Logs** carry the request id, and the route's pattern instead of the address. No tokens, bodies, queries or values from database errors.
- **Database.** `Database.query` and `Database.transaction`, with `$1` parameters. Statements stop after 15 seconds, or after `{ seconds }` in a transaction.
  A connection that breaks or stops answering is closed, and the request gets 503. So does one that waits more than 5 seconds for a lock.
- **Members.** Everything that changes who belongs to a workspace runs in `changeMembers` or `changeMembersAsOwner`
  (`apps/api/src/workspaces/member-changes.ts`). They lock the project, so the last owner stays even with two requests at once.
- **Email.** `Mailer` (`apps/api/src/email/mailer.ts`) is one method, `send`. With `API_EMAIL=log` (development) it writes to the log. Otherwise it
  fails until a provider is chosen, because invitation links let people in and must not be in a log. Call `EmailLimits.allow` before sending
  to an address that someone typed. Like the `/sdk` limits, it counts in memory.
- **CORS.** `/v1` for `API_CORS_ORIGINS`, `/sdk` for the allowed websites of the project. A `/sdk` preflight always gets a yes: it has no
  key to look at, and refusing it would hide the website from the turned-away list.
- **`/sdk/*`.** `SdkGuard` checks every route there: `projectKey` in the body, then the `Origin`, then the limits (`person` in the body, address, key).
  A route adds `@Public()` and gets its project from `@SdkProjectId()`. Keys and websites are kept in memory for 30 seconds, so a removal
  reaches every instance within a minute. Limits are counted in memory too: each instance of the API has its own.
- **Keys.** A new project gets its public key from `ProjectKeys.create(tx, projectId, 'public')`. `signingSecrets(projectId)` gives every secret to check a signature with.
- **Pictures** (`apps/api/src/assets`). The browser uploads to the private `uploads` bucket with a signed address. `POST .../assets/:assetId/check`
  reads the real type, refuses what is not a picture or an SVG that can run scripts, and writes a new file without hidden data, plus smaller copies, to `assets`.
  Only then does anyone get an address. It holds the asset's id: triggers find the id in drafts and versions.
  Every hour the API removes pictures that no draft or cover used for a week, uploads that were never checked, and the files of deleted projects.
  A picture that was ever published stays, because release files keep its address.
- **Events.** `POST /sdk/events` checks a batch, puts it in memory and answers 202. `EventWriter` writes in groups every 200 ms, tries again while
  the database is away, and empties itself before a stop. A process that is killed loses what it had not written, at most a moment's worth when the
  database is healthy. When 50,000 events wait, the answer is 503 and the SDK sends again later. The event id makes that safe: only an event that was not
  stored before changes progress and answers. An event about an unknown guide is stored without the guide.
- **Studio** (`apps/api/src/studio`, docs/studio.md). A one-time link is exchanged for a session of 60 minutes that may only read one guide,
  set one element of its draft, and end. Both tokens are stored as hashes, and every call checks member, guide and website again.
- **Results** (`apps/api/src/results`). Every ten minutes `Summarizer` adds the events up to the last full hour to the summaries, a limited number for each lock.
  Answers add what happened since, read from `events`. What changes the past changes the summaries in the same transaction: an event that arrives late, and `identify`.
  Both lock the project's row in `summaries` with `for share`; code that moves or adds events must do the same. `ResultsService` reads everything in one snapshot.
- **Load test of the overview.** `apps/api/overview-load-test.mjs` makes 10 million events in a database of its own and measures.
  Measured locally on 4 shared cores, with 100,000 people, over 7, 30 and 90 days. The target is 300 ms for the overview; results of one guide have none.

  | Overview | Median | 95th percentile | Slowest |
  |---|---|---|---|
  | Load 3 to 4 | 89 to 97 ms | 110 to 130 ms | 207 ms |
  | With 1,180 events that are not summed yet, load falling from 27 to 13 | 99 to 145 ms | 118 to 228 ms | 308 ms |
  | 16 other busy processes, load 17 to 28 | 151 to 161 ms | 210 to 314 ms | 494 ms |
  | Right after the first sum of all 10 million events, during vacuum | 140 to 195 ms | 203 to 1,228 ms | 3,661 ms |

  Results of one guide: a median of 266 to 361 ms, and up to 862 ms with the busy processes.
- **Load test.** `node apps/api/load-test.mjs` sends 500 events a second and counts what arrived. Its first lines say how to run it.

Guides (`apps/api/src/guides`):

- **Drafts** may be unfinished. `checkGuideDraft` refuses only a wrong shape and characters that Postgres cannot store. Publishing checks the rest.
- **Saving** names the revision it started from. An older one gets 409 with the name of the person who saved last.
- **The live version** moves only when someone publishes. Pause, archive and restore leave it where it is. Unpublish takes it off.
- **Deleting** is refused while the draft or live version of another item holds the guide's id in a `flowId`.

Articles and updates (`apps/api/src/articles`, `apps/api/src/updates`):

- They have the drafts, stages and history of a guide. `apps/api/src/content` holds what the three share.
- **Clean HTML.** `cleanHtml` is a list of what is allowed; the rest goes. It runs when a draft is saved and, because old versions and translations did not pass there, when a file is written.
  A new place that gives article HTML to people must call it too.
- **`ArticleFiles`** writes the files of a release before the release itself. A path names a version, so files never change and an earlier release keeps working.
  Raise the number after `articles/` when the content of a file changes for the same version.
- **An update's** cover, labels and date are in columns, the rest is in the draft. A version holds all of it. Labels are read when the release is built, so a new name needs no publishing.
- **Deleting a collection** with articles is refused until the caller says `?articles=keep` or `delete`. Collections inside it move to the top level.
- **The public page** (`public-page.controller.ts`) keeps everything of a page in memory for 30 seconds, and compares dates when it answers.

Publishing (`apps/api/src/releases`, for users of the API: `docs/publishing.md`):

- **Anything that changes what people see** calls `lockProject` first and `requestRelease` in the same transaction. That lock always comes before others.
- **`Publisher`** publishes for real, checks everything that is then live together, and rolls back when there is a problem or it was only a check.
- **`ReleaseWorker`** runs inside every instance of the API. The unique index on `building` keeps it to one build per project. The pointer is written last, under the project lock,
  and only by a build that nobody overtook. A build whose instance disappeared is taken over after two minutes.
- **`buildRelease`** reads only live versions and drops links to guides that are not live. Articles are only listed in it.
- Translations are published with the item, under the keys of `Translation` in the contracts. An outdated line is still used.
- **Translations of a draft** (`apps/api/src/content/translations.ts`) are lines with the text they were translated from. They are saved line by line, without a revision: for the same line, the last save wins.
  An item also has unpublished changes when they differ from the live ones, in the languages that the workspace has now. Guides and updates have endpoints for them, articles not yet.

`pnpm test` runs without Docker. `*.int-spec.ts` runs against the local stack with `pnpm test:api`, one file after another, because a release worker takes the builds of every project.

## Dashboard

- **Colors** live only in `apps/dashboard/src/theme/tokens.css`. Tailwind (`theme/tailwind.css`, without its default palette) and PrimeNG
  (`app/theme.ts`) read them. `scripts/check-colors.mjs`, part of `pnpm lint`, refuses a color value anywhere else.
- **Yellow** (`beacon`, the tone `waiting`, `severity="warn"` on a button) only marks changes that wait to be published.
- **Shared parts** are in `apps/dashboard/src/app/ui`: use them before a PrimeNG component of the same kind. In development, `/samples` shows them all.
  Ask before something that cannot be undone with `Confirm.ask()`. For the rest, do it and offer Undo with `Toasts.show(text, undo)`.
- **Addresses.** A page of a workspace is `/w/:workspaceId/<page>`. The pages are in `app/shell/workspace.routes.ts`, the sidebar in `app/shell/pages.ts`.
  Outside a workspace: `/welcome` (first run) and `/workspaces`. Another workspace starts all its pages anew (`WorkspaceReuse`).
- **`CurrentWorkspace`** is there for every page of a workspace: `apiPath('/guides')` for the API, `url('guides')` for links,
  and `waiting.reload()` after a change that has to be published.
- **Guides** (`app/guides`). A tab of a guide page injects `GuideEditor`: it reads `draft()` and gives every change to `change()`, which saves it,
  keeps a copy in the browser until the server has it, and asks before it would overwrite a teammate. The routes of the tabs are in `guide-page/guide-page.routes.ts`.
- **Product updates** (`app/updates`). `UpdateEditor` and `GuideEditor` are both a `DraftEditor`, so an update is saved the same way. Whatever else gets a draft, such as an article,
  extends it too, and shows `<app-save-problems>`. `PublishGuide` publishes updates as well.
- **The public updates page** (`app/public-updates`, `/updates/:slug`) is outside of the sign-in and calls the API with `PublicApi`. It is drawn in the browser, so the web server
  answers 200 also for a page that is off: the API says 404, and `PageHead` then asks search engines to leave it out.
- **Calls to the API** go through `Api`. It adds the sign-in, turns every problem into an `ApiFailure`, and sends people whose sign-in ended to the sign-in page and back.
  Load with `resource()` and pass the `abortSignal`. Until there is a value, `<app-load-state [of]="…">` shows that it loads, or what went wrong with "Try again".
- **Users.** What somebody searches for there is often a name or an email, so the filters of the list are in `PeopleView` and never in the address.
- **Browser tests** (`apps/dashboard/tests`) check the pages at 390 and 1280 px, by keyboard, and with axe for contrast. `pnpm test:browser` runs them,
  on port 4200 or `DASHBOARD_PORT`. They need Chromium once: `pnpm --filter @fnara/dashboard exec playwright install chromium`.

## Local Supabase

Primary path: `docker compose -f docker/docker-compose.dev.yml up -d`.

| Service | Purpose | Host port |
|---|---|---|
| `db` | Supabase Postgres | 54322 |
| `auth` | GoTrue | via gateway |
| `rest` | PostgREST | via gateway |
| `storage` | Supabase Storage API, files kept in a named volume | via gateway |
| `gateway` | nginx routing `/auth/v1`, `/rest/v1` and `/storage/v1` | 54321 |
| `meta`, `studio` | Database UI | 54323 |
| `migrate` | Applies `supabase/migrations/`, then `seed.sql`, then exits | none |

- Left out: Realtime, Edge Functions, analytics, mail server, image transformation (imgproxy).
- `storage` uses the local file backend, so no S3 or MinIO container is needed. It runs its
  own migrations in the `storage` schema and needs `rest` and `auth` up first.
- Ports bind to `127.0.0.1` only. Keys are local demo values and must never be used elsewhere.
- Image tags are pinned, matched to those used by the pinned Supabase CLI.
- Reset: `docker compose -f docker/docker-compose.dev.yml down -v`, then `up -d`.
- The nginx gateway is lighter than the Kong gateway Supabase uses. Kong rejects any
  request that lacks a valid `apikey` header, while nginx forwards everything. Row-level
  security and JWT checks still run in PostgREST, Auth and Storage, so data stays protected.
  The only difference is that a request missing `apikey` fails in dev but not on hosted Supabase.
  Dev code must therefore always send `apikey`, which `supabase-js` does by default.

`supabase/config.toml` is kept, so `npx supabase start` and `npx supabase db reset` still
work as an alternative. Both use the same migrations, seed and ports, so run only one at a time.

`docker-compose.yml` (Enterprise) runs `api` and `dashboard` against a Postgres or Supabase
instance that the operator supplies. It contains no dev keys.

## Caching and CI

- Local Turborepo cache by default, no accounts needed.
- GitHub Actions persists the Turborepo cache directory with `actions/cache`, shared
  between CI runs.
- Netlify never builds: Actions builds the dashboard and uploads it, so it uses the same cache setup.
- No Vercel. A self-hosted remote cache server can be added later through `TURBO_API`,
  `TURBO_TOKEN` and `TURBO_TEAM`, with no code change.
- `ci.yml`: boundary check, then lint, typecheck, test and build for affected packages,
  then size check. A second job runs `pnpm test:browser`: the dashboard and the built SDK on `apps/demo`.
- `database.yml`: starts the local stack and runs `pnpm test:db` and `pnpm test:api` when the database, the API, the contracts or the scripts change.
- `release.yml`: manual. Picks patch/minor/major, folds `CHANGELOG.md` (`scripts/release.mjs`), runs `pnpm verify`, publishes the dashboard to Netlify, then commits, tags and creates a GitHub Release.
- `deploy-dashboard.yml`: PR previews on Netlify. Merging to `main` does not publish.
- `deploy-db.yml`: applies `supabase/migrations` to the staging Supabase project on pushes to `main`.

## Implementation order

Work happens on `chore/scaffold`. No commit or push without a request.

1. Workspace root, `turbo.json`, `tsconfig` package.
2. `contracts` and `ui-primitives`.
3. `sdk` and `studio`, with boundary and size checks.
4. `api`, then `dashboard`.
5. Supabase files and dev compose.
6. Dockerfiles and Enterprise compose.
7. GitHub workflows, templates, docs.

## Done when

- `pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass.
- A deliberate forbidden import in `sdk` fails both boundary checks.
- `sdk` bundle is under budget.
- Dev compose starts healthy, migrations and seed apply, `pnpm test:db` passes, and a file can be uploaded to
  and read back from a test bucket through `/storage/v1`.
- `npx supabase start` and `npx supabase db reset` succeed.
- `GET /health` answers on the API, and the dashboard `/health` route renders.
- Both Dockerfiles build.

GitHub Actions and Netlify can only be verified after a push.

## To verify later

- GitHub Environments `staging` and `production`, and their secrets (`deploy-db.yml` needs `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_ID` in `staging`).
- Netlify site (created empty, no git link) deployed from `deploy-dashboard.yml`; secrets `NETLIFY_AUTH_TOKEN` and `NETLIFY_SITE_ID`. Netlify free blocks private org repos, so its git integration is not used.
- Staging API allows Netlify preview origins.
- First real release run: do a dry run, then a real one. Release pushes to `main` directly, so it breaks if main gets protected to PR-only.
