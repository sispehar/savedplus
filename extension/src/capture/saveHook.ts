/**
 * Save-time capture.
 *
 * Runs on every LinkedIn page and watches for the native Save / Unsave control. When you
 * save a post anywhere — feed, search, a post page — it lands in the index immediately,
 * with a *real* save timestamp, and offers to tag it while you still remember why you
 * saved it.
 *
 * Two design decisions worth knowing:
 *
 * 1. **We store a stub, not a full extraction.** The feed's markup is nothing like the
 *    saved-posts list's, and its class names are build hashes. Rather than maintain a
 *    second fragile extractor, we write what we can read generically (URN, real save
 *    time, author, visible text) and let the next sync fill in the rest — `mergePost`
 *    already prefers a complete body over a partial one and never touches user data.
 *
 * 2. **Being wrong is self-healing.** If we mis-detect a save, the next full sweep won't
 *    find that post in the list and will archive it. Nothing is lost either way.
 *
 * No React here: this loads on every LinkedIn page, so it has to stay small.
 */

import { getAllTags, getPost, upsertPosts, putPost } from '../lib/db'
import { avatarFor } from '../lib/avatar'
import { createTagRecord } from '../lib/tagFactory'
import { makeSearchBlob } from '../lib/postMerge'
import { postedAtFromUrn } from '../lib/urn'
import * as S from '../lib/scraper/selectors'
import type { StoredPost, Tag } from '../types/models'

const TOAST_HOST_ID = 'savedplus-toast'
const TOAST_MS = 7000
const MAX_TAG_CHIPS = 8

let installed = false

// ── Storage ──────────────────────────────────────────────

function buildStub(urn: string, gist: { author: string; text: string; avatar?: string }, now: number): StoredPost {
  const author = gist.author || '(Unknown)'
  const post: StoredPost = {
    urn,
    id: urn,
    author,
    authorKey: author.toLowerCase(),
    role: '',
    isCompany: false,
    permalink: `https://www.linkedin.com/feed/update/${urn}/`,
    body: gist.text,
    bodyTruncated: false,
    // The next sync will replace this with a proper read from the saved-posts card.
    bodyComplete: false,
    avatar: { ...avatarFor(author, false), src: gist.avatar },
    contentType: 'post',
    relativeTimeAtScrape: '',
    postedAt: postedAtFromUrn(urn, now),
    // Captured at the top of the list, so it outranks everything already stored. The next
    // full sweep restates this from LinkedIn's real ordering.
    savedOrder: now,
    // The whole point: an actual save time, which no amount of scraping can recover.
    savedAt: now,
    firstIndexedAt: now,
    indexedAt: now,
    lastSeenAt: now,
    lastSyncedAt: now,
    searchBlob: '',
    tagIds: [],
    isRead: false,
    schemaVersion: 3,
  }
  post.searchBlob = makeSearchBlob(post)
  return post
}

async function recordSave(urn: string, gist: { author: string; text: string; avatar?: string }): Promise<StoredPost | null> {
  const now = Date.now()
  const existing = await getPost(urn)
  // Re-saving something archived brings it back with its tags and notes intact.
  const stub = buildStub(urn, gist, now)
  if (existing) {
    const revived: StoredPost = {
      ...existing,
      archivedAt: undefined,
      deletedOnLinkedIn: false,
      savedAt: now,
      savedOrder: now,
      lastSeenAt: now,
      lastSyncedAt: now,
    }
    await putPost(revived)
    return revived
  }
  const result = await upsertPosts([stub], { now })
  return result.posts[0] ?? null
}

async function recordUnsave(urn: string): Promise<void> {
  const existing = await getPost(urn)
  if (!existing) return
  // Archive rather than delete — tags and notes outlive the save.
  await putPost({ ...existing, archivedAt: Date.now() })
}

// ── Toast ────────────────────────────────────────────────

const TOAST_CSS = `
:host { all: initial; }
.wrap {
  position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%);
  z-index: 2147483000;
  font-family: 'Manrope Variable', ui-sans-serif, -apple-system, sans-serif;
  background: rgba(20, 18, 14, 0.94);
  color: #fff;
  border-radius: 12px;
  padding: 12px 14px;
  box-shadow: 0 18px 48px -12px rgba(0, 0, 0, 0.55);
  backdrop-filter: blur(6px);
  max-width: min(460px, 92vw);
  animation: in 0.16s ease-out;
}
@keyframes in { from { opacity: 0; transform: translate(-50%, 8px); } to { opacity: 1; transform: translate(-50%, 0); } }
.hd { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 700; }
.hd .dot { width: 7px; height: 7px; border-radius: 50%; background: #3fbb9d; flex: none; }
.hd .who { font-weight: 500; color: rgba(255,255,255,0.72); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hd .x { margin-left: auto; flex: none; cursor: pointer; color: rgba(255,255,255,0.55); font-size: 15px; line-height: 1; padding: 2px 4px; background: none; border: 0; }
.hd .x:hover { color: #fff; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.chip {
  font: inherit; font-size: 11px; font-weight: 600;
  border: 1px solid rgba(255,255,255,0.22); background: rgba(255,255,255,0.08);
  color: #fff; border-radius: 999px; padding: 4px 9px; cursor: pointer;
}
.chip:hover { background: rgba(255,255,255,0.18); }
.chip.on { background: #3fbb9d; border-color: #3fbb9d; color: #0d2b24; }
.new { display: flex; gap: 6px; margin-top: 8px; }
.new input {
  font: inherit; font-size: 12px; flex: 1; min-width: 0;
  background: rgba(255,255,255,0.09); border: 1px solid rgba(255,255,255,0.2);
  color: #fff; border-radius: 7px; padding: 5px 8px; outline: none;
}
.new input::placeholder { color: rgba(255,255,255,0.45); }
.new button {
  font: inherit; font-size: 12px; font-weight: 700; cursor: pointer;
  background: #3fbb9d; color: #0d2b24; border: 0; border-radius: 7px; padding: 5px 11px;
}
`

let toastSheet: CSSStyleSheet | null = null
let hideTimer: number | null = null

function ensureToastRoot(): ShadowRoot {
  let host = document.getElementById(TOAST_HOST_ID)
  if (!host) {
    host = document.createElement('div')
    host.id = TOAST_HOST_ID
    document.body.appendChild(host)
    host.attachShadow({ mode: 'open' })
  }
  const root = (host as HTMLElement & { shadowRoot: ShadowRoot }).shadowRoot
  if (!toastSheet) {
    toastSheet = new CSSStyleSheet()
    toastSheet.replaceSync(TOAST_CSS)
  }
  if (!root.adoptedStyleSheets.includes(toastSheet)) {
    root.adoptedStyleSheets = [toastSheet]
  }
  return root
}

function dismissToast(): void {
  if (hideTimer != null) { clearTimeout(hideTimer); hideTimer = null }
  document.getElementById(TOAST_HOST_ID)?.remove()
}

function scheduleDismiss(ms = TOAST_MS): void {
  if (hideTimer != null) clearTimeout(hideTimer)
  hideTimer = window.setTimeout(dismissToast, ms)
}

async function showSavedToast(post: StoredPost): Promise<void> {
  const root = ensureToastRoot()
  root.querySelector('.wrap')?.remove()

  const tags = await getAllTags()
  const applied = new Set(post.tagIds)

  const wrap = document.createElement('div')
  wrap.className = 'wrap'
  wrap.setAttribute('role', 'status')

  const hd = document.createElement('div')
  hd.className = 'hd'
  const dot = document.createElement('span')
  dot.className = 'dot'
  const label = document.createElement('span')
  label.textContent = 'Saved to SavedPlus'
  const who = document.createElement('span')
  who.className = 'who'
  who.textContent = post.author && post.author !== '(Unknown)' ? `· ${post.author}` : ''
  const close = document.createElement('button')
  close.className = 'x'
  close.textContent = '×'
  close.setAttribute('aria-label', 'Dismiss')
  close.addEventListener('click', dismissToast)
  hd.append(dot, label, who, close)

  const chips = document.createElement('div')
  chips.className = 'chips'

  const persist = async (next: Set<string>) => {
    const fresh = await getPost(post.urn)
    if (!fresh) return
    await putPost({ ...fresh, tagIds: [...next] })
  }

  const addChip = (tag: Tag) => {
    const chip = document.createElement('button')
    chip.className = 'chip' + (applied.has(tag.id) ? ' on' : '')
    chip.textContent = tag.label
    chip.addEventListener('click', () => {
      if (applied.has(tag.id)) applied.delete(tag.id)
      else applied.add(tag.id)
      chip.classList.toggle('on', applied.has(tag.id))
      void persist(applied)
      // Interacting means they're still using it — don't yank it away.
      scheduleDismiss()
    })
    chips.appendChild(chip)
  }

  // Most-recently-created tags first: that's what a heavy saver reaches for.
  for (const tag of tags.slice(-MAX_TAG_CHIPS).reverse()) addChip(tag)

  const newRow = document.createElement('div')
  newRow.className = 'new'
  const input = document.createElement('input')
  input.placeholder = tags.length ? 'New tag…' : 'Tag this post…'
  input.setAttribute('aria-label', 'New tag name')
  const addBtn = document.createElement('button')
  addBtn.textContent = 'Add'

  const createTag = async () => {
    const value = input.value.trim()
    if (!value) return
    const existing = tags.find((t) => t.labelKey === value.toLowerCase())
    let tag = existing
    if (!tag) {
      tag = await createTagRecord(value, tags.length)
      tags.push(tag)
      addChip(tag)
    }
    applied.add(tag.id)
    chips.querySelectorAll<HTMLElement>('.chip').forEach((el) => {
      if (el.textContent === tag!.label) el.classList.add('on')
    })
    await persist(applied)
    input.value = ''
    scheduleDismiss()
  }

  addBtn.addEventListener('click', () => { void createTag() })
  input.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Enter') { e.preventDefault(); void createTag() }
    if ((e as KeyboardEvent).key === 'Escape') dismissToast()
    scheduleDismiss(TOAST_MS * 2)
  })
  newRow.append(input, addBtn)

  wrap.append(hd, chips, newRow)
  root.appendChild(wrap)
  scheduleDismiss()
}

// ── The hook ─────────────────────────────────────────────

/**
 * Listen for save/unsave clicks. Capture phase, because LinkedIn's own handler often
 * removes the menu item from the DOM before a bubbling listener would see it.
 */
export function installSaveHook(): void {
  if (installed) return
  installed = true

  document.addEventListener('click', (event) => {
    const control = S.closestControl(event.target)
    if (!control) return

    const action = S.classifySaveControl(control)
    if (!action) return

    // Read the DOM synchronously — LinkedIn tears the menu down immediately after.
    const urn = S.findPostUrnNear(control)
    if (!urn) {
      console.debug('[SavedPlus/save] matched', S.describeUnmatched(control), 'but found no post URN')
      return
    }
    const container = S.findPostContainerNear(control, urn)
    const gist = container ? S.readPostGist(container) : { author: '', text: '' }

    void (async () => {
      try {
        if (action === 'unsave') {
          await recordUnsave(urn)
          console.info('[SavedPlus/save] archived', urn)
          return
        }
        const post = await recordSave(urn, gist)
        console.info('[SavedPlus/save] captured', urn, 'as', post?.author)
        if (post) await showSavedToast(post)
      } catch (err) {
        console.error('[SavedPlus/save] capture failed:', err)
      }
    })()
  }, true)
}
