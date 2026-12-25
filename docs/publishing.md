# Publishing

Websites never ask the API which guides to show. Publishing writes one static file, the **release**, and the SDK reads that.

## Anyone can read the release file

It is public, like every script on a website. **Never put secrets, prices that are not public, or names and emails of customers in:**

- **audience rules.** `plan is enterprise-acme` tells every visitor that Acme is a customer. The rules are checked in the browser, so they decide what is *shown*, not what is *private*.
- texts, links and pictures of a live guide, also one that is shown to a few people only, or that starts next month.
- **published updates with a date in the future.** They are in the file at once, with their date, and the SDK hides them until then. Leave news that must stay secret as a draft.

The file holds only live versions, the theme, the frequency limits and the languages. It never holds drafts, the internal name or folder of a guide, or anything about members. The API refuses to write a field that the contract does not know.

## What happens

1. `POST /v1/projects/:projectId/publish` with `{ "itemIds": [...] }` checks the drafts. When one has a problem, nothing is published, and the answer lists the problems per item. `.../publish/check` gives the same answer without publishing.
2. The new versions and the request for a release are saved together. Pause, resume, unpublish, archive and delete of a live guide, and a change to `.../release-settings` (theme, limits, languages), ask for a release too.
3. Every two seconds the API looks for requests. It builds the file from what is live at that moment, checks it, uploads it as `<project>/<number>-<attempt>.json`, and then points `<project>/pointer.json` to it. The snippet holds the address of the pointer (`GET .../releases` gives it).

| | |
|---|---|
| Time until people see it | A few seconds to build, and up to 30 more for the pointer that browsers keep. A page that is open keeps its release until it is loaded again |
| Release files | Kept by browsers for a year. They never change, and are never removed while the project exists |
| Start and end dates | Are in the file. Nothing is built when they pass |
| Several requests | One build at a time for each project. A newer request takes the place of one that waits |

A link to a paused, archived or unpublished guide is left out of the file. Its button goes, or only closes where people would otherwise be stuck. Its checklist item goes too. All of it comes back when the guide is live again.

`POST /v1/projects/:projectId/{guides|articles|updates}/:id/discard` with `{ "revision": n, "savedAt": "…" }` puts the live version back into the draft, and the item no longer waits to be published. The live translations come back too: a changed one would still wait to be published. It answers 409 when someone saved after that revision or, with `savedAt`, a translation since then, when nothing is live, or when nothing waits to be published.

## Articles and updates

- **Articles** are not in the release, only their titles, summaries and collections. Each has a file for every language it is translated to,
  `<project>/articles/1/<article>/<version>.<language>.json`, and each language has one search file with the words of all articles. The release holds their addresses.
  A build writes only what is not in the live release yet. A language without a file uses the main one, whose files have no language in their name.
- Rich text is cleaned when it is saved, and again when the file is written. Scripts, styles, forms and embedded pages are taken out. A video is a block of its own, and only YouTube addresses can be published.
- Moving, ordering or renaming articles and collections, and changing a label, reach people without publishing.
- **Updates** are in the release with all their text: the newest 100, in the order of their dates. The public page shows up to 1,000.
- An update published without a date gets the date of that moment. An update dated tomorrow appears tomorrow, and nothing is built then.

`GET /v1/updates-pages/:slug` is the public page: no sign-in, and `feed.xml` under it is the RSS feed. The API and browsers keep an answer for 30 seconds each,
so a change is there within a minute, and a page that was turned off gives 404.

## When a build fails

People keep the release they had. The API tries 8 times in about 18 minutes, then the release is `failed` and the log has `A release failed`. Content that cannot be shown fails at once, because trying again would not help.
`GET .../releases` shows the reason, and `POST .../releases` builds again.

`POST .../releases/:number/restore` goes back to an earlier release at once. It does not change any guide: the next publish or pause builds from what is live in the dashboard again.
