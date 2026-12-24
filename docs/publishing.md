# Publishing

Websites never ask the API which guides to show. Publishing writes one static file, the **release**, and the SDK reads that.

## Anyone can read the release file

It is public, like every script on a website. **Never put secrets, prices that are not public, or names and emails of customers in:**

- **audience rules.** `plan is enterprise-acme` tells every visitor that Acme is a customer. The rules are checked in the browser, so they decide what is *shown*, not what is *private*.
- texts, links and pictures of a live guide, also one that is shown to a few people only, or that starts next month.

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

## When a build fails

People keep the release they had. The API tries 8 times in about 18 minutes, then the release is `failed` and the log has `A release failed`. Content that cannot be shown fails at once, because trying again would not help.
`GET .../releases` shows the reason, and `POST .../releases` builds again.

`POST .../releases/:number/restore` goes back to an earlier release at once. It does not change any guide: the next publish or pause builds from what is live in the dashboard again.
