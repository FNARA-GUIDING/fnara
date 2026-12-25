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

## In the dashboard

"Pick on your site" at an element asks for the page: an allowed website and a path, the last one remembered in this
browser. The tab opens in the press itself, without an `opener`, and gets the address when the link is there. Before it
asks for the link, the dashboard saves the draft, with `{ "selectors": [], "grade": "missing" }` where there was no
element. The address with the token goes to that tab only.

While it waits, the dashboard reads the guide every 3 seconds and when its window gets the focus: for 65 minutes, until
the person presses "Stop waiting" or leaves the guide, or gets a new link. After the first pick it looks every 10
seconds, because the studio offers "Pick again". It takes the element of the slot into the
editor and keeps what was typed meanwhile, also when an autosave runs into the pick. When something else was saved too
and there are unsaved changes, the person chooses, as after any save; "Keep my changes" takes the pick along, also when the waiting has ended or the page was reloaded meanwhile.
It does not ask while the page is hidden, waits after "too many requests", and looks once more after the 65 minutes, up to 5 times when that does not get through.
A teammate who changes that element by hand meanwhile looks the same as a pick, and is taken as one.

A pick is newer than what the person typed for that element before it arrived: it replaces that, the message says so, and
Undo brings it back. When the guide no longer asks for the element, the dashboard stops looking and says so.

It is at the element of the trigger so far. It works for every slot (`guides/studio`).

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

How a studio takes the answers:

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

## On the website

**What is a link.** `fnara-studio=` with a token of the right form: 43 characters of base64url (32 random bytes).
Anything else, such as an empty one, is no link: it stays in the address, the guides show, and nothing is loaded or
removed. Anyone can make up a token of the right form. A visitor who opens such a link loads the studio and sees "This
link does not work", without guides, until they press "Close studio" or reload the page.

**Start.** The snippet takes `fnara-studio=…` (the last one) out of the address while the page is still being read, so
the site's router sees only its own fragment, unchanged. Keep the snippet in the `head`, before the site's scripts. The
SDK does the same when it runs, for a bundled SDK and for an older copy of the snippet: there, a router that reads the
address first sees the token. A link starts the studio when the page loads. One that only changes the fragment of a page
that is already open does not, so open links in a new tab.

With a link the SDK creates no core: no release, no guides, no events, no `identify`, and calls to the SDK do nothing.
It loads `fnara-studio.js` from the folder of its other files (`filesUrl`, or `studioUrl` for another address), with the
nonce of its own script. So `fnara-studio.js` has to be published next to `fnara.js`, from the same release. If the file
does not load, the page works as usual. A visitor without a link never loads it.

**Token.** It waits in memory until `init`, also a late one (only the first `init` counts), goes to
`/sdk/studio/start`, and is stored nowhere. When `fnara.js` does not load, the snippet drops it. A reload before the
answer came loses it: open a new link. A start that the reload interrupts leaves a session that nobody holds, and that
runs out by itself.

**Reload.** The session token is in `sessionStorage` of the tab (`fnara:<projectKey>:studio`), so the studio goes on
after a reload and on the next page of the website. A page that the browser brings back from before the studio started
(the back button) is loaded again, so it shows no guides either. The token is removed when the session ends. A new link
replaces it, and ends the old session, only once it has worked: one that does not work leaves the running session, which
a reload or "Close studio" brings back.

**The bar** at the bottom of the page names the guide and what the element is for, shows the time left, warns in the last
5 minutes and ends the session. It asks `/sdk/studio/guide` every minute, when the person comes back to the tab and when
the time seems to be up, so a lost access shows soon and a clock that jumped ends nothing. A website that renders its
`body` anew gets the bar back within 5 seconds. It is in English.

**The end.** "End session" tells the server and then loads the page again, which has its guides. When the server does
not answer, the bar says so and keeps the session, to try again. "Close studio" then gives it up: it runs out by itself.
Offline, the page is not loaded again, and the guides come back with the next load. The bar says that it is closed before
the page is loaded again, so it also does when the website asks "Leave site?" and the person stays. While the session of
an earlier link is still to go on, it says that instead.

**Frames.** Frames of the same website that also have the snippet share the session. They can show a bar of their own,
guides may show in a frame that loads before the start has answered, and "End session" in a frame reloads only that
frame. Part 3 decides about frames.

**What the messages can tell.** A link that was used, has expired or was made for another allowed website all answer
401, with one message. A website that is not allowed gets no readable answer, so it shows the same message as an API
that is away, which names both causes.

**Content security policy.** Nothing more than the SDK needs: the nonce on the snippet (or the address of the files) in
`script-src`, and the API in `connect-src`. Its styles are a sheet made by script, which needs no `style-src`; only old
browsers that cannot make one need `'unsafe-inline'` there, as for guides.

## What a site can see

Scripts on the website run beside the studio. They could read the session and do what it can: read this draft and set
this one element. Use the studio on websites whose scripts you trust.

The address the page was loaded with, token included, stays readable in `performance.getEntriesByType('navigation')`.
The token is used up by then, unless the start did not get through. A window that the page opens, and a duplicated tab,
get a copy of `sessionStorage`, so the studio runs there too, with the same session. Ending it in one ends it for all:
the others say so at their next check.

A redirect takes the fragment along. If the chosen page redirects to another website, the studio does not start, and
scripts there could read the link, which stays unused for up to 5 minutes. Choose a page that does not redirect to another
website.
