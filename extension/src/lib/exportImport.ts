/**
 * Backup and restore. The whole index lives in one browser profile's IndexedDB — clearing
 * site data, switching machines, or a bad migration loses every tag and read flag with no
 * way back. This is the escape hatch, and it deliberately predates any schema change.
 */

import { getAllPosts, getAllTags, getAllMeta, getDB, putPostsBulk, putTag, setMeta } from './db'
import { avatarFor } from './avatar'
import { makeSearchBlob } from './postMerge'
import { postedAtFromUrn } from './urn'
import { SP_TAG_PALETTE } from '../ui/palette'
import type { Avatar, StoredPost, Tag } from '../types/models'

export const EXPORT_FORMAT = 'savedplus-export'
export const EXPORT_VERSION = 1

export type SavedPlusExport = {
  format: typeof EXPORT_FORMAT
  version: number
  exportedAt: number
  counts: { posts: number; tags: number }
  posts: StoredPost[]
  tags: Tag[]
  meta: { key: string; value: unknown }[]
}

export type ImportMode = 'merge' | 'replace'

export type ImportResult = {
  postsAdded: number
  postsUpdated: number
  tagsAdded: number
  /** Rows the file contained that had no usable URN, and were therefore not imported. */
  postsSkipped: number
  mode: ImportMode
}

// ── Export ───────────────────────────────────────────────

export type ExportOptions = {
  /**
   * Export only these posts — what "export selection" in the bulk bar produces.
   *
   * Tags still go out in full: a subset that referenced tag ids the file didn't define
   * would import as posts tagged with nothing.
   */
  urns?: Set<string>
}

export async function buildExport(options: ExportOptions = {}): Promise<SavedPlusExport> {
  const [allPosts, tags, meta] = await Promise.all([getAllPosts(), getAllTags(), getAllMeta()])
  const posts = options.urns ? allPosts.filter((p) => options.urns!.has(p.urn)) : allPosts
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: Date.now(),
    counts: { posts: posts.length, tags: tags.length },
    posts,
    tags,
    meta,
  }
}

function stamp(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Serialize the index — or a selection of it — and hand it to the browser as a download. */
export async function downloadExport(options: ExportOptions = {}): Promise<number> {
  const data = await buildExport(options)
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  const kind = options.urns ? 'selection' : 'backup'
  a.download = `savedplus-${kind}-${stamp(data.exportedAt)}.json`
  a.style.display = 'none'
  // The anchor must live in the host document — a detached node's click is ignored,
  // and an anchor inside our shadow root would not reach the browser's download flow.
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Revoke on the next task so the download has definitely started.
  setTimeout(() => URL.revokeObjectURL(url), 0)
  return data.counts.posts
}

// ── Import ───────────────────────────────────────────────

// ── Coercion ─────────────────────────────────────────────
//
// A backup file is user-supplied input that gets written straight into the store every later
// read trusts. Nothing downstream re-validates: `filterPosts` calls `p.tagIds.includes(...)`,
// `PostCard` reads `post.avatar.grad[0]`, search relies on `searchBlob` being a string. One
// row with a null `tagIds` — a hand-edited file, a truncated download, a backup from a future
// schema — therefore didn't fail the import, it crashed the shell on *every subsequent load*,
// with no way out but clearing site data for linkedin.com, which deletes the whole index.
//
// So every field is coerced to its type here, at the only boundary where untrusted rows come
// in. Rows without a usable URN are dropped and counted rather than repaired: the URN is the
// primary key, and a row without one has no identity to merge against.

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback
}
function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}
function optNum(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}
function bool(v: unknown): boolean {
  return v === true
}
function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}

/** A usable avatar, rebuilt from the author name when the stored one is malformed. */
function coerceAvatar(raw: unknown, author: string, isCompany: boolean): Avatar {
  const a = raw && typeof raw === 'object' ? (raw as Partial<Avatar>) : null
  const grad = Array.isArray(a?.grad)
    ? a.grad.filter((x): x is string => typeof x === 'string')
    : []
  if (typeof a?.initials === 'string' && a.initials && grad.length === 2) {
    return { initials: a.initials, grad: [grad[0], grad[1]], src: str(a.src) || undefined }
  }
  // Deterministic from the name, so a repaired avatar looks the same as a scraped one.
  return { ...avatarFor(author, isCompany), src: str(a?.src) || undefined }
}

const URN_RE = /^urn:li:(?:activity|share|ugcPost):\d+$/
/** Only ever a LinkedIn post URL. A permalink lands in an <a href>, so it is not a free field. */
const PERMALINK_RE = /^https:\/\/(?:www\.)?linkedin\.com\//i

export function coercePost(raw: unknown, now: number): StoredPost | null {
  if (!raw || typeof raw !== 'object') return null
  const p = raw as Record<string, unknown>

  const urn = str(p.urn)
  if (!URN_RE.test(urn)) return null

  const author = str(p.author) || '(Unknown)'
  const isCompany = bool(p.isCompany)
  const body = str(p.body)
  const notes = str(p.notes).trim() || undefined

  const thumbRaw = p.thumbnail && typeof p.thumbnail === 'object'
    ? (p.thumbnail as Record<string, unknown>)
    : null
  const linkRaw = p.linkPreview && typeof p.linkPreview === 'object'
    ? (p.linkPreview as Record<string, unknown>)
    : null

  const indexedAt = num(p.indexedAt, now)
  const permalink = str(p.permalink)

  const post: StoredPost = {
    urn,
    // `id` is what every UI mutation matches on; a row whose id doesn't match its urn is
    // unreachable from the list, so it's derived rather than trusted.
    id: urn,
    author,
    authorKey: str(p.authorKey) || author.toLowerCase(),
    role: str(p.role),
    network: p.network === '1st' || p.network === '2nd' || p.network === '3rd+' ? p.network : undefined,
    isCompany,
    permalink: PERMALINK_RE.test(permalink)
      ? permalink
      : `https://www.linkedin.com/feed/update/${urn}/`,

    body,
    bodyTruncated: bool(p.bodyTruncated),
    bodyComplete: bool(p.bodyComplete),

    thumbnail: thumbRaw
      ? {
          kind: thumbRaw.kind === 'video' ? 'video' : 'image',
          caption: str(thumbRaw.caption),
          src: str(thumbRaw.src) || undefined,
        }
      : undefined,
    linkPreview: linkRaw && str(linkRaw.title)
      ? { title: str(linkRaw.title), site: str(linkRaw.site) }
      : undefined,
    avatar: coerceAvatar(p.avatar, author, isCompany),
    contentType: p.contentType === 'article' ? 'article' : 'post',

    relativeTimeAtScrape: str(p.relativeTimeAtScrape),
    postedAt: optNum(p.postedAt) ?? postedAtFromUrn(urn, now),

    savedOrder: num(p.savedOrder, 0),
    savedAt: optNum(p.savedAt),

    firstIndexedAt: num(p.firstIndexedAt, indexedAt),
    indexedAt,
    lastSeenAt: num(p.lastSeenAt, indexedAt),
    lastSyncedAt: num(p.lastSyncedAt, indexedAt),

    archivedAt: optNum(p.archivedAt),
    deletedOnLinkedIn: bool(p.deletedOnLinkedIn),
    duplicateOf: URN_RE.test(str(p.duplicateOf)) ? str(p.duplicateOf) : undefined,
    pendingUnsave: optNum(p.pendingUnsave),
    unsaveError: str(p.unsaveError) || undefined,

    searchBlob: '',
    tagIds: strList(p.tagIds),
    isRead: bool(p.isRead),
    notes,

    schemaVersion: 3,
  }
  // Rebuilt rather than trusted: a stale blob means the post is silently unsearchable, and
  // it's derived from fields we've just normalized anyway.
  post.searchBlob = makeSearchBlob(post)
  return post
}

export function coerceTag(raw: unknown): Tag | null {
  if (!raw || typeof raw !== 'object') return null
  const t = raw as Record<string, unknown>
  const id = str(t.id)
  const label = str(t.label).trim()
  if (!id || !label) return null
  return {
    id,
    label: label.slice(0, 64),
    labelKey: (str(t.labelKey) || label).toLowerCase(),
    // A NaN or out-of-range index makes spGetPalette return undefined, and PostCard then
    // reads .bg off it.
    paletteIdx: Math.abs(Math.trunc(num(t.paletteIdx, 0))) % SP_TAG_PALETTE.length,
    order: optNum(t.order),
  }
}

export function parseExport(text: string): SavedPlusExport {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('That file is not valid JSON.')
  }
  const obj = raw as Partial<SavedPlusExport> | null
  if (!obj || obj.format !== EXPORT_FORMAT) {
    throw new Error('That file is not a SavedPlus backup.')
  }
  if (typeof obj.version !== 'number' || obj.version > EXPORT_VERSION) {
    throw new Error(`Backup version ${String(obj.version)} is newer than this extension understands.`)
  }
  if (!Array.isArray(obj.posts) || !Array.isArray(obj.tags)) {
    throw new Error('Backup is missing its posts or tags.')
  }
  return {
    format: EXPORT_FORMAT,
    version: obj.version,
    exportedAt: typeof obj.exportedAt === 'number' ? obj.exportedAt : Date.now(),
    counts: obj.counts ?? { posts: obj.posts.length, tags: obj.tags.length },
    posts: obj.posts,
    tags: obj.tags,
    meta: Array.isArray(obj.meta) ? obj.meta : [],
  }
}

/**
 * Merge an incoming post into an existing one. User-authored state is additive — a restore
 * should never silently drop a tag or un-read a post, so tags union and isRead is sticky.
 */
function mergeIncoming(existing: StoredPost, incoming: StoredPost): StoredPost {
  return {
    ...existing,
    ...incoming,
    // `incoming` has been through coercePost, but `existing` is whatever is already in the
    // store — including a row written by an older build, before imports were validated.
    tagIds: Array.from(new Set([...strList(existing.tagIds), ...incoming.tagIds])),
    isRead: existing.isRead === true || incoming.isRead,
  }
}

export async function applyImport(
  data: SavedPlusExport,
  mode: ImportMode = 'merge',
): Promise<ImportResult> {
  const result: ImportResult = {
    postsAdded: 0, postsUpdated: 0, tagsAdded: 0, postsSkipped: 0, mode,
  }
  const now = Date.now()

  // Coerce the whole file before touching storage, so a 'replace' can't clear the index and
  // then discover the replacement was unusable.
  const incomingTags = data.tags.map(coerceTag).filter((t): t is Tag => t !== null)
  const incomingPosts: StoredPost[] = []
  for (const raw of data.posts) {
    const post = coercePost(raw, now)
    if (post) incomingPosts.push(post)
    else result.postsSkipped += 1
  }
  if (result.postsSkipped > 0) {
    console.warn(`[SavedPlus/import] skipped ${result.postsSkipped} rows with no usable URN`)
  }

  if (mode === 'replace') {
    const db = await getDB()
    const tx = db.transaction(['posts', 'tags'], 'readwrite')
    await Promise.all([tx.objectStore('posts').clear(), tx.objectStore('tags').clear(), tx.done])
  }

  const existingTags = new Set((await getAllTags()).map((t) => t.id))
  for (const tag of incomingTags) {
    if (!existingTags.has(tag.id)) result.tagsAdded += 1
    await putTag(tag)
  }

  const existingPosts = new Map((await getAllPosts()).map((p) => [p.urn, p]))
  const toWrite: StoredPost[] = []
  for (const post of incomingPosts) {
    const current = existingPosts.get(post.urn)
    if (current) {
      toWrite.push(mergeIncoming(current, post))
      result.postsUpdated += 1
    } else {
      toWrite.push(post)
      result.postsAdded += 1
    }
  }
  await putPostsBulk(toWrite)

  for (const row of data.meta) {
    if (!row || typeof row.key !== 'string' || !row.key) continue
    // 'onboarded' is about this browser's state, not the backup's — restoring it would
    // strand the user in an onboarding overlay for an index that is already populated.
    if (row.key === 'onboarded') continue
    // Likewise the captured API request: its queryId carries a build hash that has almost
    // certainly rotated since the backup was taken, and apiCapture re-reads a live one from
    // the performance timeline anyway.
    if (row.key === 'apiTemplate') continue
    await setMeta(row.key, row.value)
  }

  return result
}

/** Read a user-picked file and apply it. Returns a human-readable summary. */
export async function importFromFile(file: File, mode: ImportMode = 'merge'): Promise<ImportResult> {
  const text = await file.text()
  return applyImport(parseExport(text), mode)
}
