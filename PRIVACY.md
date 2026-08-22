# SavedPlus — Privacy Policy

**Last updated: 21 August 2026**

SavedPlus is a browser extension that makes your own LinkedIn saved posts searchable and
taggable. It has no server, no account, and no analytics.

## The short version

Everything SavedPlus builds stays in your browser profile. There is no SavedPlus backend to
send anything to. The only server the extension ever talks to is LinkedIn itself, using the
session you are already signed in with, to read the saved-posts list you are already looking
at.

No data is sold, rented, shared, or transferred to anyone.

## What SavedPlus stores, and where

All of the following is local to the browser profile on the machine you installed it on.

**IndexedDB** (database `savedplus`, on the `linkedin.com` origin)

- One record per saved post: its LinkedIn activity URN, author name and headline, post text,
  a permalink, image URLs, and the publication date decoded from the URN.
- The tags, notes and read/unread marks you add.
- Your preferences, your saved views, and bookkeeping flags (schema version, whether the
  first index has run).

**`chrome.storage.local`** — whether the extension is paused, the time of the last index, and
four counts (total, unread, tagged, number of tags) so the toolbar popup can show them
without reading the page.

**`localStorage`** (on `linkedin.com`) — a copy of your preferences and a small "already
indexed" hint, both read before the first frame is painted so the interface does not flash.

**`sessionStorage`** (on `linkedin.com`) — a single flag that prevents a reload loop during
the first index. Discarded when the tab closes.

## What SavedPlus sends over the network

- **Requests to `www.linkedin.com`.** To read your saved-posts list, SavedPlus either drives
  LinkedIn's own "Show more results" button in the page, or repeats the same request the page
  itself just made, paginated, using your existing LinkedIn session cookie. These are requests
  to LinkedIn for your own data, made from your own browser.
- **Images from `licdn.com`**, LinkedIn's content CDN. Author avatars and post thumbnails are
  displayed by URL rather than copied, so your browser fetches them from LinkedIn the same way
  it would on any LinkedIn page.

That is the complete list. There are no requests to any other host, no telemetry, no crash
reporting, no advertising or tracking identifiers, and no remotely-loaded code — every line
the extension runs ships inside the package.

## What leaves your browser

Only what you explicitly export. **Settings → Backup → Export** writes a JSON file to your
downloads folder containing your index. That file is yours; SavedPlus never uploads it, and
nothing reads it back except an Import you choose to run.

## Deleting your data

- **Uninstalling** the extension removes what it kept in `chrome.storage.local`.
- The index itself lives with the `linkedin.com` origin. Remove it from
  `chrome://settings/content/all` → `linkedin.com` → *Delete data*, or in DevTools →
  Application → Storage. **This is irreversible and takes your tags and notes with it**, so
  export a backup first if you may want them.

## Permissions, and why each one is needed

| Permission | Why |
|---|---|
| `storage` | Remembers whether the extension is paused, and the counts shown in the toolbar popup. |
| `https://www.linkedin.com/*` | The extension only does anything on LinkedIn: it reads the saved-posts list and replaces that one page with its own interface. It requests access to no other site. |

## Children

SavedPlus is not directed at children. LinkedIn's own terms require users to be 16 or older.

## Changes

Material changes to this policy will be published here, with the date above updated, before
they take effect in a released version.

## Contact

Questions or requests about this policy: **simon.spehar@flint.si**
