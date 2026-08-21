/**
 * Backup and restore. The whole index lives in one browser profile's IndexedDB — clearing
 * site data, switching machines, or a bad migration loses every tag and read flag with no
 * way back. This is the escape hatch, and it deliberately predates any schema change.
 */

import { getAllPosts, getAllTags, getAllMeta, getDB, putPostsBulk, putTag, setMeta } from './db'
import type { StoredPost, Tag } from '../types/models'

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
    tagIds: Array.from(new Set([...existing.tagIds, ...incoming.tagIds])),
    isRead: existing.isRead || incoming.isRead,
  }
}

export async function applyImport(
  data: SavedPlusExport,
  mode: ImportMode = 'merge',
): Promise<ImportResult> {
  const result: ImportResult = { postsAdded: 0, postsUpdated: 0, tagsAdded: 0, mode }

  if (mode === 'replace') {
    const db = await getDB()
    const tx = db.transaction(['posts', 'tags'], 'readwrite')
    await Promise.all([tx.objectStore('posts').clear(), tx.objectStore('tags').clear(), tx.done])
  }

  const existingTags = new Set((await getAllTags()).map((t) => t.id))
  for (const tag of data.tags) {
    if (!existingTags.has(tag.id)) result.tagsAdded += 1
    await putTag(tag)
  }

  const existingPosts = new Map((await getAllPosts()).map((p) => [p.urn, p]))
  const toWrite: StoredPost[] = []
  for (const post of data.posts) {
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
    // 'onboarded' is about this browser's state, not the backup's — restoring it would
    // strand the user in an onboarding overlay for an index that is already populated.
    if (row.key === 'onboarded') continue
    await setMeta(row.key, row.value)
  }

  return result
}

/** Read a user-picked file and apply it. Returns a human-readable summary. */
export async function importFromFile(file: File, mode: ImportMode = 'merge'): Promise<ImportResult> {
  const text = await file.text()
  return applyImport(parseExport(text), mode)
}
