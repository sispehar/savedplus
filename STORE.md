# Chrome Web Store submission

Everything the Developer Dashboard asks for, written out. Copy from here into the form.

---

## 1. Package

```bash
cd extension
npm run icons        # only when design/icon.svg changed
npm test             # 236 checks; do not submit on a red suite
npm run package      # → release/savedplus-<version>.zip
```

`npm run package` is the only thing that should ever be uploaded. A plain `npm run build`
emits source maps, and CRXJS lists every one of them in `web_accessible_resources` — which
would serve the extension's full unminified source to any page on linkedin.com. The script
sets `SP_RELEASE=1` to suppress them and then refuses to build a zip if any survive.

Bump `version` in `extension/package.json` before every submission. The store rejects a
re-upload of a version it has already seen; the manifest version is derived from that field
and the packaging script asserts they agree.

---

## 2. Listing

**Name** (45 char limit)

```
SavedPlus — Saved Posts Search & Tags
```

> ✅ **Resolved** — the manifest now uses this name. Background: LinkedIn's brand guidelines
> prohibit using "LinkedIn" in a third-party product *name* (descriptive use in the
> description is fine), and Chrome Web Store policy prohibits using a third party's trademark
> in a way that suggests affiliation. Keep it this way, and keep the icon free of LinkedIn's
> logo, wordmark, and its blue.

**Summary** (132 char limit — the manifest `description`)

```
Search, tag, and mark-read your LinkedIn saved posts. Indexed locally; nothing leaves your browser.
```

**Category:** Workflow & Planning · **Language:** English

**Description**

```
LinkedIn lets you save posts. It does not let you find them again.

SavedPlus indexes your saved posts into your own browser and replaces the saved-posts
page with something you can actually use.

WHAT YOU GET

• Full-text search across post text, authors and your own notes
• Tags, combined with AND or OR, plus an "untagged" view and an author facet
• Read / unread marks, so a long list stops being a wall
• Private notes on any post — why you saved it, what to do with it
• Saved views: name a filter combination and come back to it
• Bulk select to tag, mark read, export or unsave many posts at once
• Keyboard driven: j/k to move, e to mark read, t to tag, / to search, ? for the list
• Cleanup that finds duplicates and posts LinkedIn no longer shows
• Sort by save order, publication date, author, or length
• Light and dark, following LinkedIn's own theme

PRIVATE BY CONSTRUCTION

There is no SavedPlus server. Your index lives in your browser's own storage and is never
uploaded. No analytics, no tracking, no accounts, no remote code. The only server the
extension talks to is LinkedIn, using the session you are already signed in with, to read
the list you are already looking at. To build the index, SavedPlus repeats the page's own
request for your saved-posts list, paginated, from your own browser; if that fails, it
falls back to clicking the page's own "Show more results" button.

Export a JSON backup any time — and do, because clearing site data for linkedin.com
deletes the index along with it.

UNSAVING IS DELIBERATELY TWO STEPS

Marking a post to unsave only marks it. A separate, explicitly-requested run clicks
LinkedIn's own unsave control for each one, and a post is only reported unsaved once
LinkedIn confirms it. Unsaved posts move to an archive here, keeping their tags and notes.

Not affiliated with, endorsed by, or sponsored by LinkedIn Corporation. LinkedIn is a
trademark of LinkedIn Corporation.
```

---

## 3. Privacy tab

**Single purpose**

```
SavedPlus makes the user's own LinkedIn saved posts searchable and organisable. It indexes
the saved-posts list into local browser storage and replaces linkedin.com/my-items/saved-posts/
with an interface that can search, tag, annotate and mark-read those posts. It does nothing on
any other page or site.
```

**Permission justifications**

| Field | Justification |
|---|---|
| `storage` | Stores whether the user has paused the extension, the timestamp of the last index, and four aggregate counts (total / unread / tagged / tag count) so the toolbar popup can display them without injecting into or messaging the page. |
| Host permission `https://www.linkedin.com/*` | The extension's entire function is on LinkedIn. It reads the user's saved-posts list from the page (or by repeating the page's own request for it) and renders its interface in place of that one page. No other origin is requested. |
| Content script on all LinkedIn frames | Navigating to saved posts from inside the LinkedIn app does not re-render the page: LinkedIn hides the current route and loads the legacy saved-posts document into a same-origin `/preload/` iframe. Without `all_frames`, the extension is never injected into the frame that is actually showing the user their saved posts. Exactly one frame mounts the interface; the rest exit in a few hundred bytes of work. |
| Remote code | **No.** All code is contained in the package. Fonts are bundled as woff2. Nothing is `eval`'d, and no script is fetched at runtime. |

**Data usage — check these**

- Personally identifiable information: **No**
- Health information: **No**
- Financial and payment information: **No**
- Authentication information: **No**
- Personal communications: **No**
- Location: **No**
- Web history: **No**
- User activity: **No**
- Website content: **No**

> These answer "do you *collect* it", which the store defines as transmitting data off the
> user's device. SavedPlus reads website content but never transmits it anywhere — there is no
> server to transmit to. If a reviewer questions this, the honest expansion is: post text is
> read from the page and written to IndexedDB on the same origin, and leaves the machine only
> through a user-initiated Export to a local file.

**Certifications** — all three are true and must be checked:

- Not being sold to third parties, outside of approved use cases
- Not being used or transferred for purposes unrelated to the item's single purpose
- Not being used or transferred to determine creditworthiness or for lending purposes

**Privacy policy URL** — required. `PRIVACY.md` in this repo is the text; it needs a public
URL before submission. Cheapest route: enable GitHub Pages on the repo, or paste it into a
GitHub Gist and use that link.

---

## 4. Graphic assets

| Asset | Spec | Status |
|---|---|---|
| Store icon | 128×128 PNG | ✅ `extension/public/icons/128.png` |
| Screenshots | 1280×800 or 640×400, 1–5, PNG/JPEG | ❌ **must be captured** |
| Small promo tile | 440×280 PNG | ⚠️ optional, but without one the listing is not eligible for any store surfacing |

Screenshots are the one step that cannot be automated from here — they need a real signed-in
LinkedIn account with a populated saved-posts list. Five worth taking, in this order:

1. The shell with a search query typed and results highlighted
2. Two tags combined, with the any/all switch visible
3. Select mode with several posts checked and the bulk bar up
4. The cleanup panel with real duplicate/archive counts
5. Dark mode

Blur or replace real names before uploading — these are public listing images, and they will
otherwise publish third parties' names and faces.

---

## 5. Before you click submit

- [ ] `npm test` green
- [ ] `version` bumped in `extension/package.json`
- [ ] `npm run package`, and the zip loaded unpacked once and smoke-tested by hand
- [ ] Name decided (see the trademark note above)
- [ ] Privacy policy at a public URL, pasted into the Privacy tab
- [ ] Screenshots captured and scrubbed of other people's names
- [ ] Description's "not affiliated with LinkedIn" line kept

---

## 6. Standing risk, stated plainly

LinkedIn's User Agreement prohibits automated access to the service, including scraping and
using undocumented endpoints. SavedPlus does both: it drives the page's own controls, and its
faster path replays LinkedIn's internal `voyager/api/graphql` request with the user's session
cookie.

Two consequences worth accepting knowingly rather than discovering later:

1. **Listing risk.** LinkedIn actively files complaints against extensions that automate its
   site, and Google removes items on a credible rights-holder complaint. This is the single
   most likely reason for the listing to disappear, and no amount of code quality changes it.
2. **User risk.** Automated request volume is attributable to the signed-in account. A full
   sweep of a large library is hundreds of API requests, which is not human-shaped traffic.

Both are reduced, not removed, by making the API route opt-in rather than the default — the
DOM path is slower but is genuinely just clicking the page's own button. `chooseSource()`
already takes a `preferApi` flag; nothing exposes it in Settings yet. The API path ships on by
default, and the description (§2, "PRIVATE BY CONSTRUCTION") now says so explicitly.
