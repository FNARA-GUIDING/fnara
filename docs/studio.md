# The studio: links and sessions

The studio runs on the customer's website and saves a picked element to the draft of a guide. It has no sign-in of its
own: a member asks for a link in the dashboard, and the SDK exchanges the token in it for a session. Publishing still
needs a person in the dashboard. Shapes: `@fnara/contracts` (`studio.ts`).

## The link

`POST /v1/projects/:projectId/guides/:guideId/studio-links` with `{ "pageUrl", "slot" }`, signed in as a member.
It answers `{ "url" }`: the page with `#fnara-studio=<token>`, or `&fnara-studio=<token>` behind a fragment that was
already there (the route of a single-page app). A text fragment (`:~:`) is dropped. The SDK reads the token from the
end of the fragment and removes it.

- The page is `https`, or `http` on `localhost`, `127.0.0.1` or `[::1]`, without a user name, on an allowed website.
- The slot is the one element the session may set. The guide must already ask for it (409 otherwise): the trigger starts
  on a click or an element, the step has a `reveal` or `skipWhen`, the checklist item is done when an element is clicked.
  A step's own element can be new. A centered step that had no element, or one without selectors, then gets the
  placement `auto`. One that had an element stays centered.
- An account gets 20 links in 10 minutes.

## The session

All are `POST`, with the public key as `projectKey` in the body, from the website of the link.

| Path | Body | Answer |
|---|---|---|
| `/sdk/studio/start` | `token` | `session`, `guide` (`name`, `type`, `draft`), `slot`, `expiresInSeconds` |
| `/sdk/studio/guide` | `session` | the same, without `session` |
| `/sdk/studio/element` | `session`, `element` (`selectors`, `grade`: not `missing`) | like `guide`, with the new draft |
| `/sdk/studio/end` | `session` | 204, also when there was no such session |

A token works once, within 5 minutes. A session lasts 60 minutes. Every link that does not work gets the same 401, and
so does every session that does not work: ended, run out, the member removed, the guide deleted or archived, another
website or key. After 10 failed starts in a minute, an address gets 429.

Which website asks is checked first, as for everything under `/sdk`, before the token or the session is looked at:

- **A website that was never allowed, or was removed:** 403 without CORS headers, so the studio cannot read it and only
  sees a failed request. For up to 30 seconds after a removal, another instance of the API may still let the website
  through: the studio routes then answer their usual 401. A public key that stopped working gets a 401 without CORS
  headers too, so the studio sees only a failed request.
- **Another allowed website of the workspace:** the usual 401, which the studio can read. The link or session still
  works on its own website.

For part 2:

- A 401 ends the session. The studio says so, and how to open a new one.
- A 409 or 400 is an answer about the pick, and the session goes on.
- Anything else can pass: a failed request, a 429 or a 5xx. A removed website also looks like a failed request. The
  studio keeps the session and the pick, and asks `/sdk/studio/guide` again a few times, waiting longer each time. If
  that answers, it goes on, and the draft shows whether the pick was saved. If it still gets no answer, it says that it
  cannot reach Fnara, and offers to try again or to open a new link from the dashboard.
- A failed `/sdk/studio/start` may be tried again. A 401 then means that the link no longer works: it is used up, maybe
  by the try whose answer got lost, or has expired.

Saving changes that element in the latest draft, and nothing else but the placement above, so it keeps what a teammate
saved. Their open editor then gets the usual 409 and reloads. A step or item that is gone: 409.

The database keeps only SHA-256 hashes of both tokens (`builder_sessions`), and the API removes what is over every hour.

## What a site can see

Scripts on the website run beside the studio. They could read the session and do what it can: read this draft and set
this one element. Use the studio on websites whose scripts you trust.

A redirect takes the fragment along. If the chosen page redirects to another website, the studio does not start, and
scripts there could read the link, which stays unused for up to 5 minutes. Choose a page that does not redirect to another
website.
