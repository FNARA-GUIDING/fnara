# Changelog

All notable changes are listed here. Add a line under **Unreleased** in every PR that changes behaviour.
The Release workflow folds Unreleased into a dated version entry.

## [Unreleased]

### Added
- Dashboard and API: translate product updates, in a Languages tab like the one of guides: title, summary, content and the description of the cover. The panel in your app and the public page show them once the update is published.
- Dashboard: translate guides. Each text is next to its translation, with how far every language is, and a mark on lines whose text changed since. Translations wait with the draft, go live when the guide is published, and are copied with it.
- API: read and save the translations of a guide, line by line, so two people can translate at the same time. A guide whose translations changed counts as changed, in its history and in what publishing would change too, and discarding puts the live ones back.
- Dashboard: write the resource center. Sections for guides, a checklist, articles, what's new, links and contact, with search and tabs on or off, and the text and corner of its button. It says when another resource center is live already, and marks links to guides that cannot start.
- Dashboard: write checklists. Each item starts a guide, opens a page or does nothing, and is done when it is clicked, a guide is finished, your site sends an event, or an element is clicked. An item that leads to a guide that cannot start, such as one that is not published, is marked in the list.
- Dashboard: write hotspots and surveys. Several hotspots in one guide, each with its element, look, side and tip. Surveys with up to 20 questions of five types, their choices or scale, and a thank-you message. Reorder, duplicate or delete with Undo, and see in the list what is not finished.
- Dashboard: write announcements. Choose a message in three sizes or a banner at the top or bottom, its color, whether it covers the page or makes room for itself, and whether it can be closed. A message that nobody could close is marked.
- Dashboard: product updates. A list with status, search, labels and how people reacted, and a page to write each one: title, summary, content, cover, labels and a date. With a date to come, an update shows up by itself, and its time zone is always said. A public page shows all updates to anyone, in the look of your guides and in your languages, with links for each update, reactions, and a feed. Turn it on, and choose its address and title, under "Public page".
- Dashboard: pictures in tours. Choose or drop a file in a picture block, watch it upload, and describe it for screen readers or mark it as only decoration.
- SDK: ready for the studio. A one-time studio link opens a small bar on your website with the guide, what the element is for, the time left and a button to end. While it runs, the page shows no guides and records nothing, and visitors without a studio link never download it. Nothing makes these links for you yet: the dashboard button comes later. Paste the snippet again, high in the `head`, so your own scripts do not see the link's token (docs/studio.md).
- Studio: pick an element on your website with the mouse, touch or the keyboard alone, also in menus and dialogs, see how reliably it can be found again, and save it to the draft of the guide.
- Contracts: shapes and checks for the six guide types, release files and events, with an example release.
- SDK: loads the published release and keeps the last good one, knows the person, follows page changes in single-page apps, and never lets its own errors reach the site.
- SDK: decides which guides start by themselves, from the page and person rules, triggers, repeat, delay, dates, priority and limits in the release, and remembers in the browser what the person already saw.
- Database: tables for members, guides, articles, updates, people, results and releases, closed to browsers. `pnpm test:db` checks them.
- API: sign-in with the Supabase access token, access per project and role, one error shape, a request id, and `GET /v1/me`. It needs the new `API_DATABASE_URL` (docs/env.md).
- API: create, rename and delete a workspace, invite people by email, change roles, remove members and leave. The last owner always stays. Emails go to the log with the new setting `API_EMAIL=log`, which `pnpm dev` uses; production needs a provider first.
- Element finder: finds the element a guide points at, says how far the match can be trusted, and never picks between two equal matches.
- API: guides and folders. Drafts are saved apart from the live version and never overwrite a teammate's, with history, restore, pause, archive, duplicate and a list of what publishing would change.
- API: upload pictures up to 20 MB straight to storage. The file itself is checked before it gets an address, smaller copies are made, and pictures that nothing uses are removed after a week. It needs `SUPABASE_SERVICE_ROLE_KEY` (docs/env.md).
- API: allowed websites per workspace, with a list of websites that were turned away, public keys and signing secrets that can be replaced while the old one still works, and rate limits for `/sdk`. New settings: `API_SECRETS_KEY` and `API_PROXY_HOPS` (docs/env.md).
- API: publish one or many guides together, after a check that names what to fix. Publish, pause, resume, unpublish and changes to theme, limits or languages reach websites in under a minute, as a static file. A failed build leaves the previous release in place, and you can go back to an earlier one. The file is public: never put secrets in audience rules (docs/publishing.md).
- API: `POST /sdk/events` receives events in batches and `POST /sdk/identify` stores traits, joins what a person did before signing in, and returns their progress. With a signing secret, known people must be signed.
- API: knowledge base and product updates. Articles in collections and sub-collections, and updates with labels, a cover and a date in the future, with drafts, history and restore. Rich text is cleaned on the server, and videos can only come from YouTube. Articles and their search index are static files in every language. Updates have a public page that you can turn on, with an RSS feed. Reactions and "was this helpful" are counted (docs/publishing.md).
- Database: old events are deleted every night. The setting `event_months_kept` says how many months to keep, 13 unless changed (docs/env.md).
- API: results. An overview with active people, people reached and completions against the period before, people per day, and guides that need a look; results for each guide by step, item, hotspot, question or link; survey replies in pages and as a CSV file. They count people, not events, over 7, 30 or 90 days in UTC.
- API: people. A list with search, tabs, filters by attribute and CSV export, a profile with guides, survey answers and activity, and a check that says for each rule of a guide whether this person passes, and why. Reset a guide for one person, or delete a person with everything stored about them.
- Demo site: a small website to try the SDK on, with an Arabic page and a page with a strict content security policy. `pnpm dev` starts it on http://localhost:4300, and `pnpm test:browser` tests the built SDK on it.
- Dashboard: guides. A list with tabs by stage, search, type and folder filters, folders, and how many people saw and completed each guide. A new guide starts from one of six types. Each guide has a page with Publish, a history to restore from, and autosave that keeps what you typed when the network is gone and never overwrites a teammate.
- Dashboard: audience and timing of a guide. Rules for pages and users with suggestions from what your site sent, what starts the guide, when it shows again, delay, priority and dates. The tab says the rules back in plain words, counts the users who match, and warns about rules that contradict each other.
- SDK: plays tours. A card beside the element or in the center, a dark page around the bright element, steps that move on with a button, a click, a hover or typed text, YouTube videos, right-to-left layout, keyboard and screen reader support, and it goes on after a page change or reload, also when the next page is slow. It works with menus and popovers that close when they lose the focus, and inside dialogs of the site, also on pages that use the CSS `zoom`. The back button does not bring back a step the person already did. A site with a content security policy has to allow the guide pictures in `img-src`, and `https://www.youtube-nocookie.com` in `frame-src` for videos.
- SDK: plays announcements. A message in the center in three sizes, or a banner at the top or bottom in the brand color or a status color, over the page or pushing it down together with a fixed header. It can be closed or not, and goes away by itself at the end date. A message and a tour do not start over each other. Host the new file `fnara-announcement.js` next to `fnara.js`.
- SDK: plays checklists. A button with the progress in a bottom corner opens the list. An item starts a guide or opens a page, and is ticked off when it is clicked, when your app reports an event, when a guide is finished, or when an element is clicked, also before the list was opened. The progress follows an identified person to other browsers.
- SDK: shows the resource center. A button in a bottom corner opens a panel, full screen on a phone, with guides to start, the progress of a checklist, links and a way to reach you: an email, a link, or an event that opens your own chat. People read your articles in the panel, say whether one helped, and search articles and guides, also with a typing mistake. What's new lists your product updates with their labels, takes a reaction, and the button counts the ones a person has not seen.
- SDK: plays surveys. A card in the corner asks one question at a time: 0 to 10, a rating, one or several choices, or open text, with required questions, progress and a thank-you message. Each answer counts as soon as it is given, and a reload goes on at the same question. The file `fnara-survey.js` is loaded when a page needs it.
- SDK: plays hotspots. A pulsing dot or a help icon beside the element opens a tip on hover, click or tap, and always with the keyboard. Beacons follow their element and hide with it, stay or go away after they were opened, and opened ones are remembered over page loads. Host the new file `fnara-hotspot.js` next to `fnara.js`.
- Dashboard: sidebar, workspace switcher, account menu, and a top bar that says how many changes wait to be published. The search box (Ctrl K) jumps to pages, guides, articles and people. New accounts name their first workspace. The workspace is part of the address, so links can be shared. Deploy builds need the new variable `API_URL` (docs/env.md).
- Dashboard: forgot password, a page that accepts the invitation from an email, and an account page to change your name and password.
- Dashboard: workspace settings. Rename or delete the workspace, choose the allowed websites and see which were turned away, manage members and invitations, and replace the public key or signing secret. Removing or replacing something says what stops working.
- Dashboard: settings for the look of guides, with an example and a warning for colors that are hard to see, for languages, and for how often guides may start by themselves.
- Dashboard: users. A list with search, tabs, filters by attribute and CSV export, and a page for each person with attributes, guides, survey answers and activity. "Check a guide" says for every rule whether this person passes, and with which value. Reset a guide for one person, or delete a person.
- SDK: reports what people did to `apiUrl`, in batches and when the page is left, keeps unsent events over a reload, and tries again when the API is away. `identify` brings the progress of the person from the server, so guides finished in another browser stay away and a reset guide comes again on the person's next visit, after 30 minutes without activity. A guide open in one tab does not open in another (not on plain HTTP pages). Sites that use the script tag must add `apiUrl` to `Fnara.init` (it is in the new snippet), or nothing is sent. A strict content security policy has to allow the API in `connect-src`.
- Dashboard: overview and results. The overview says what needs a look, with a button that opens the place to fix it, four figures, the people reached per day, and the steps to set up until they are done. Each guide has its results: the steps of a tour, the items of a checklist, the answers of a survey with a CSV export, or what people clicked. Over 7, 30 or 90 days, and every chart can be shown as a table.
- Dashboard: edit the steps of a tour on its Content tab: add, duplicate, delete with Undo and reorder them by dragging or by keyboard, and edit the blocks of each step.
- Dashboard: settings of each step of a tour: the element it points at (written by hand for now), the side, size and dimming of the card, how the tour moves on, what happens when the element is not there, what to open first and when to skip the step; and for the whole tour, progress and the Back button.
- API: links and sessions for the studio. A member gets a link for one element of one guide, which works once, for 5 minutes, on an allowed website. The session it opens lasts 60 minutes and can only read that guide, save that element to its draft, and end. The studio itself comes later.
- Dashboard: the Publish page lists what waits, says what changed and what is in the way, publishes some or all of it, discards the changes of one item, and shows the releases on your website.

### Changed
- SDK: the tour player is now its own file, `fnara-tour.js`, loaded from the same folder. A bundled SDK (`fnara.mjs`) without the `filesUrl` option can no longer show tours.
- Dashboard: new violet look with its own fonts. Sign up asks for a name, and for the password once.
- Database: `flows` and `flow_versions` are now content items with versions, and `events` replaces `telemetry_events`. The service-role key no longer opens the tables.

### Fixed
- SDK: a guide that was closed or completed, a ticked checklist item and an opened hotspot stay so when another tab of the same browser saves at the same moment.
- SDK: a guide of the person before no longer records events or starts another guide for the next person after `identify` or `reset`.
- Local stack: a browser can upload pictures. The gateway now answers the question a browser asks before an upload to another origin.

## [0.2.0] - 2026-12-21

### Added
- Dashboard: email and password sign in, sign up, auth guards and an empty `/dash` page.

## [0.1.0] - 2026-12-21

### Added
- Monorepo scaffold: dashboard, API, SDK, studio, shared contracts, local Supabase and CI.
