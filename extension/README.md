# SavedPlus

A Chrome extension that makes LinkedIn's saved posts searchable, taggable, and readable.

It indexes your saved posts into IndexedDB on your own machine and replaces
`linkedin.com/my-items/saved-posts/` with its own shell. Nothing is sent anywhere — there
is no server, no analytics, and no network access beyond linkedin.com itself.

## Using it

Search covers post text, authors and your own notes. Tags can be combined — pick several and
switch between matching **any** or **all** of them — alongside an "Untagged" view, an author
facet, and the archive. Any combination can be saved as a named view.

Bulk select (the **Select** tab, or `x`) tags, marks read, exports or stages an unsave for
many posts at once; shift-click a checkbox for a range. Unsaving is a two-step: posts are
marked here, and a separate **Apply on LinkedIn** run clicks LinkedIn's own unsave control
for each one. Unsaved posts move to the archive with their tags and notes rather than
disappearing.

**Cleanup** (the ✨ button) reports duplicates, posts LinkedIn no longer shows, and the
archive, and can merge or delete them. Both flags are recalculated at the end of every full
re-index.

| Key | |
|---|---|
| `j` / `k` | next / previous post |
| `g g` / `G` | first / last post |
| `e` | mark read or unread |
| `t` / `n` | tag / add a note |
| `o` | open the original on LinkedIn |
| `x` | select (shift-click a card for a range) |
| `/` or `⌘K` | search |
| `?` | the shortcut sheet |
| `Esc` | close, or clear the selection |

## Develop

```bash
npm install
npm run dev         # Vite + CRXJS, hot-reloads the content script
npm run build       # tsc -b && vite build  → dist/
npm run package     # store-ready zip → release/  (no sourcemaps; see ../STORE.md)
npm run lint
npm run test        # all three suites below, in order
npm run test:smoke  # end-to-end: drives the built extension in a real Chrome
npm run test:parse  # unit: the API parser, against a captured LinkedIn response
npm run test:unit   # unit: filters, index hygiene, saved-view coercion
```

Load it: `chrome://extensions` → Developer mode → **Load unpacked** → pick `extension/dist`.
After a rebuild, hit reload on the extension card and hard-reload the LinkedIn tab.

### Smoke test

`test/smoke.mjs` loads `dist/` into a real Chrome and serves `test/fixture.html` at the
actual saved-posts URL, so the content script matches and runs for real. The fixture
reproduces enough of LinkedIn's DOM for `selectors.ts` to work, including a
"Show more results" pager whose batches arrive asynchronously.

It asserts the things that are easy to regress: that non-saved-posts pages don't load
React, that the first index captures every card with fully expanded bodies, that a
returning visit paints from cache in a few milliseconds, that SPA navigation doesn't
force a page reload, and — for the organizing features — that bulk actions reach every
selected post, that a merge never drops a tag, and that the unsave run archives only what
it could confirm. Run `npm run build` first — it tests the build output, not the source.

Expected numbers are derived from IndexedDB and printed alongside the result rather than
hardcoded. That habit is what caught a sweep that archived 28 of 30 posts while reporting
success; copy it when adding assertions.

If Chrome can't be found, run `npx playwright install chromium` or set
`SP_CHROME=/path/to/chrome`.

## Architecture

Everything runs in the content script — there is no background service worker, and no
message passing between contexts beyond `chrome.storage.local`.

```
src/
  content/
    index.tsx        router — runs on every LinkedIn page, stays tiny (~2.5 KB)
    bootstrap.tsx    the app: React mount, layout takeover. Lazily imported.
    mount.ts         shadow-DOM host, layout discovery, hide/restore native DOM
    fonts.ts         document-level @font-face registration
    shared.ts        constants both halves need, with no heavy imports
  capture/
    saveHook.ts      save-time capture: watches the native Save control on every page
  lib/
    db.ts            IndexedDB (idb) — schema, migrations, guarded reads+writes, upserts
    postMerge.ts     what a sync may overwrite, and what belongs to the user
    tagFactory.ts    tag creation and ordering, shared by the UI and the save-capture toast
    urn.ts           decodes a post's real publication time from its activity URN
    prefs.ts         user preferences (IndexedDB, with a synchronous localStorage mirror)
    bootHint.ts      synchronous "is this user onboarded" hint, read before first paint
    exportImport.ts  JSON backup and restore, whole-index or a selection
    hygiene.ts       finds dead posts and duplicates; pure, so it's unit-tested
    views.ts         saved views — a named filter set, stored in `meta`
    unsave.ts        the "Apply on LinkedIn" run: drives LinkedIn's own unsave control
    sync/
      engine.ts      orchestrates a sync; owns save ordering and archiving
      source.ts      picks the API route, falls back to the DOM one
      apiCapture.ts  captures LinkedIn's own saved-items request from the perf timeline
      apiSource.ts   replays that request with our own pagination
      parseApi.ts    parses the normalized JSON response
      domSource.ts   reads the list by driving LinkedIn's "Show more results" button
      types.ts       the SyncSource interface
    scraper/
      selectors.ts   every LinkedIn DOM selector, isolated for redesign resilience
      extract.ts     one <li> → StoredPost (pure read, no DOM mutation)
      expand.ts      batched "see more" expansion before harvesting
  ui/                React 19 components rendered into the shadow root
    filters.ts       the filter model — scope, multi-tag AND/OR, authors; pure, unit-tested
    useKeyboardNav.ts  j/k/e/t/n/o/x and friends, across two focus worlds
    useSelection.ts  bulk selection, including shift-click ranges
  popup/             toolbar popup (extension origin — no IndexedDB access)
  styles/            tokens.css (:host) + components.css, adopted into the shadow root
test/                end-to-end smoke test against a LinkedIn-shaped fixture, plus units
```

### Things worth knowing before changing anything

- **The content script is split in two.** `index.tsx` runs on every LinkedIn page and must
  stay small — it imports no React, no UI and no CSS. Everything heavy lives behind the
  lazy `import('./bootstrap')` that only happens on the saved-posts URL.
- **The UI lives in an open shadow root** mounted as a flex sibling of LinkedIn's own
  center column. `mount.ts` hides LinkedIn's column rather than removing it.
- **LinkedIn's center section must stay laid out during a DOM sync.** Its post list is
  populated by an IntersectionObserver-driven lazy renderer, so `display: none` — or
  moving it outside the viewport — stops new cards from rendering. That's what the
  `shell-syncing` layout mode is for.
- **Painting must never wait on a sync.** The shell renders from IndexedDB; syncing happens
  behind it. This was the single biggest source of the old load time.
- **`savedOrder` is a rank, not a timestamp** — it reproduces LinkedIn's save order.
  `postedAt` is a real timestamp, decoded from the URN. `savedAt` is only set when
  something actually knew the save time.
- **A sync may never overwrite user data.** `postMerge.ts` is the single place that decides
  this; tags, read state and notes are the user's.
- **`selectors.ts` is the only file that should need changing after a LinkedIn redesign.**
- **Extraction must not mutate the page.** Expanding clamped bodies happens in a separate
  batched pass (`expand.ts`) — clicking "see more" and reading the text on the next
  synchronous line captures the pre-expansion body.
- **`content-visibility: auto` on `.post` implies paint containment**, which clips anything
  positioned outside a card. `.post.has-popover` opts out while a tag popover is open.
- **Save-capture matches on role + visible label, never on class names.** LinkedIn's newer
  React UI hashes every class (`_45ea2244 _170beb9c …`) and the Save control is a
  `div[role="menuitem"]` with no `aria-label` and no `data-view-name`. The labels in
  `selectors.ts` are English; another UI language disables capture rather than breaking it,
  and the next sweep picks the post up anyway.
- **Save-capture stores a stub, not a full extraction.** The feed's markup is nothing like
  the saved-posts list's, so it records the URN, a real save timestamp, and a best-effort
  author and body with `bodyComplete: false`. The next sync fills in the rest.
- **The API endpoint is never hardcoded.** Its `queryId` carries a build hash that rotates
  on every LinkedIn deploy, so `apiCapture.ts` reads the request the page already made out
  of the performance timeline and `apiSource.ts` replays it. If anything about that fails,
  `source.ts` silently uses the DOM scrape instead.
- **`start` does not paginate the saved-items query.** It is accepted, and echoed back in
  `paging`, and ignored: a request for `start:25` returns the same rows as `start:0`. What
  moves is `metadata.paginationToken` from the previous response — `base64("<last-activity-urn>-<epoch ms>")`,
  a keyset cursor. `withCursor` sets it, and finds the request-side field by *value shape* as
  well as by name, so a LinkedIn rename doesn't quietly drop the sweep back to one page.
- **A first-page request must have its cursor stripped.** `resolveRequestTemplate` captures
  whatever the page requested most recently, and the saved-posts page fetches more as you
  scroll — so the template is routinely a *mid-list* request. Reused verbatim, it pinned the
  sweep to wherever the user had scrolled to. `withCursor(url, null)` is not an optimisation.
- **The API mock in the smoke test is cursor-based on purpose.** It used to honour `start`,
  which made it more forgiving than LinkedIn and let a start-only implementation pass while a
  live sweep stopped after 25 posts. A start-honouring endpoint is still covered
  (`apiMode = 'start'`), as is one that advances on neither (`'stuck'`).
- **Only a full sweep may archive, and only if it saw enough.** A DOM sweep can honestly
  believe it finished when LinkedIn merely hadn't rendered the load-more button yet; the
  engine refuses to archive when a sweep saw less than half of what's already stored.
- **The schema upgrade is keyed off what exists, not off `oldVersion`.** An empty
  `savedplus` database can already sit at v1 with no object stores — anything that calls
  `indexedDB.open('savedplus')` without a version creates exactly that — and trusting
  `oldVersion` would skip store creation forever.
- **Unsaving is a two-step, and it only believes what it can confirm.** Marking a post
  stages `pendingUnsave` and nothing more; a separate, explicitly-requested run
  (`lib/unsave.ts`) clicks LinkedIn's own control one post at a time. A post is reported
  unsaved only once its card is gone, its control has flipped to "Save", or LinkedIn has
  said "unsaved" — anything else leaves it staged with a reason, because archiving a post
  that is still saved would hide it from both lists. Its selectors were verified against live
  LinkedIn in Aug 2026 (see the unsave section of `selectors.ts` for the markup they walk) and
  are label-based, so a miss reads as "couldn't find the unsave control" per post rather than
  as a wrong click — which is also what a non-English UI produces.
- **`labelOf` falls back to `textContent`.** `innerText` is empty inside a
  `visibility: hidden` subtree, which is exactly the state LinkedIn's column is in while our
  shell owns the layout — and that's when the unsave runner reads those labels.
- **Hygiene flags, it doesn't delete.** `lib/hygiene.ts` runs at the end of a *complete*
  full sweep (duplicate detection compares every row against every other, so a half-read
  list would invent pairs) and it clears flags as readily as it sets them. Deleting is the
  cleanup panel's job, always behind a confirm that names the number of rows.
- **Search matches `searchBlob`, so anything searchable has to rewrite it.** Notes are in
  the haystack; tag labels deliberately are not, which is why renaming a tag stays a
  one-row write.
- **The keyboard listener is attached twice and marks the event.** LinkedIn's page and our
  shadow root are separate focus worlds, so `window` and the shadow root both get a
  listener; `composedPath()[0]` is the only reliable way to ask whether focus is in a text
  field, since `event.target` is retargeted to the host.
- **The bulk bar acts on the whole selection, not the visible part of it.** Marking a
  selection read in the unread-only view hides those very cards; a bar that then tagged
  nothing would be a trap.
- **A focus ring has to be drawn inside the card.** `content-visibility: auto` implies paint
  containment, so an `outline` on a `.post` is simply never painted. `.post.is-focused` uses
  an inset shadow and an inside-the-box left bar.

## Data

Three IndexedDB stores in the `savedplus` database on the `linkedin.com` origin:
`posts` (keyed by activity URN), `tags`, and `meta` (key/value — preferences, the onboarded
flag, the data version, and saved views).

Schema changes come in two parts: `upgrade()` in `db.ts` only touches indexes, and
`migrateData()` rewrites rows afterwards in an ordinary transaction, guarded by a
`dataVersion` meta key. Keeping them apart means a failing rewrite can't leave the
database un-openable.

Because it's origin-scoped, clearing site data for linkedin.com deletes the whole index —
use **Export** in Settings to take a backup.
