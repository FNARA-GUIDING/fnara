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
`body` anew gets the bar back at once. It is in English. "Move bar up" puts it at the top, and it goes to the other edge
by itself when an element reached with the keyboard is under it. It stays above the site's own boxes: inside an open
modal dialog (all outside of one is dead), or inside an open popover that a press outside would close, and on top of the
others.

**The end.** "End session" tells the server and then loads the page again, which has its guides. When the server does
not answer, the bar says so and keeps the session, to try again. "Close studio" then gives it up: it runs out by itself.
Offline, the page is not loaded again, and the guides come back with the next load. The bar says that it is closed before
the page is loaded again, so it also does when the website asks "Leave site?" and the person stays. While the session of
an earlier link is still to go on, it says that instead.

**Frames.** The studio runs in the top page only. A frame that has the snippet takes no link, and while a session of
this tab runs it shows no bar and no guides, and records nothing. A frame that loaded before the start had answered
still shows guides until its next load. So a link does nothing on a website that only ever runs inside a frame.

## Picking an element

**Modes.** At first the page works as usual, to reach another page or open a menu, and the session goes on after a page
change. "Pick element" or Alt+Shift+P starts picking. The element under the pointer gets an outline with its name in
words, as the pointer moves: a page that scrolls under a resting mouse leaves the outline where it is. A click chooses it, and Escape or "Cancel" goes back.

**The page hears nothing while picking**, until the pick is saved or cancelled: no pointer, mouse, touch or click event,
no focus by a press, no submit and no plain key. It also does not hear that the mouse left, so a menu that opened on
hover stays open. A touch moves no slider, and frames and the controls of a video or audio are covered, as the browser
acts on those by itself. One that appears while picking is covered within about a second. Alt+Shift+P starts picking
without moving the mouse or the focus. A key or a press that began while picking stays unheard until it ends, also when
the picking or the session ends first: a held Enter that saved presses nothing of the site, and a held Escape closes no
dialog. The other way round, the page hears the end of what it heard begin: the release of a modifier such as Alt, or of
a mouse button held since before picking, which chooses nothing.

**What still reaches the website:** Tab, shortcuts with Ctrl, Alt or Meta, scrolling, and the events `pointerrawupdate`
and `gotpointercapture`. A listener that the site's own scripts put on `window` in the capture phase before the studio
loaded hears all of them.

**The bar is not part of the page.** A press or key on it reaches no listener of the site (the same early listeners
aside) and takes no focus away, so a menu that closes on a press outside stays open. A menu made by the style sheet
alone closes when the pointer leaves it for the bar: the pick stays and can be saved. Pick in such a menu with a click
in it, or with Alt+Shift+P and the keys while the pointer stays where it is.

**Keyboard.** Up and Down go to the element before and after, Left to the parent, Right to the child (swapped on a
right-to-left page), Enter or Space chooses, Escape cancels. The bar has a button for each, reached with Tab, and says
each step to screen readers. The page scrolls to the outlined element.

**After the choice** the bar says how stable the element is and why, from the finder's grade, and offers "Save", "Pick
again" and "Up to the parent". A fragile one can be saved. One that cannot be found again cannot. After the save it says
so and the page works as usual again, with "Pick again" and "End session". Nothing new starts while it saves, and the
focus stays on the button that says so.

**Words of the page.** Some selectors find an element by its name or text, or by its `id`, `name`, `aria-label` or
`data-testid`. They are saved with the guide, and the release file of a published guide is public. So the choice says
which of these words it uses, each one whole, to pick something else when they name a person or are private. A long list
scrolls, also with the arrow keys once it has the focus.

**An element that leaves the page** is said, while picking and after the choice. An equal element rendered in its place
takes over: one of the same kind with the same whole name. A large part (more than 100 elements inside) and an element
without a name are equal only by their own `aria-label`, `id` and `data-testid`: at least one of them, and all the same.
An `id` that looks generated (it has a digit or a colon, as `:r1:`) is left out. It is looked for at once, and then at
most twice a second; until the next look the outline stays where it was. An arrow key or its button looks at once. A
chosen element with no equal stays chosen: the arrows say that it is gone and do not move to another one, "Pick again"
starts anew, and it can still be saved, as it was found when it was chosen. A large part of the page is named only by
its kind and `aria-label`.

**What cannot be picked.** The elements of the studio and of the SDK (their own shadow hosts), which the finder also
does not count. What is inside a frame: the frame can be picked, as a whole. What a closed shadow root hides: only its
host can be picked, and the bar says so for a custom element that looks like one. Elements in open shadow roots can. A
modal dialog is found in open shadow roots too, not in closed ones.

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
