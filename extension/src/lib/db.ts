import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { mergePost, makeSearchBlob } from './postMerge'
import { postedAtFromUrn } from './urn'
import type { StoredPost, Tag } from '../types/models'

export interface SavedPlusSchema extends DBSchema {
  posts: {
    key: string // urn
    value: StoredPost
    indexes: {
      bySavedOrder: number
      byPostedAt: number
      byIndexedAt: number
      byAuthor: string
      byTagId: string // multiEntry on tagIds
    }
  }
  tags: {
    key: string // id
    value: Tag
    indexes: { byLabel: string }
  }
  meta: {
    key: string
    value: { key: string; value: unknown }
  }
}

const DB_NAME = 'savedplus'
const DB_VERSION = 2

/** Record shape version. Bumping this re-runs migrateData over every stored post. */
const DATA_VERSION = 3
const DATA_VERSION_KEY = 'dataVersion'

let dbPromise: Promise<IDBPDatabase<SavedPlusSchema>> | null = null

export function getDB(): Promise<IDBPDatabase<SavedPlusSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<SavedPlusSchema>(DB_NAME, DB_VERSION, {
      upgrade(database, _oldVersion, _newVersion, transaction) {
        // Deliberately keyed off what exists rather than off oldVersion. An empty
        // `savedplus` database can already sit at version 1 with no object stores at all —
        // anything that calls indexedDB.open('savedplus') without a version creates
        // exactly that — and `if (oldVersion < 1)` would then skip store creation forever,
        // leaving every write to fail with NotFoundError. Checking for each store instead
        // makes the upgrade idempotent and self-repairing.
        if (!database.objectStoreNames.contains('posts')) {
          database.createObjectStore('posts', { keyPath: 'urn' })
        }
        if (!database.objectStoreNames.contains('tags')) {
          database.createObjectStore('tags', { keyPath: 'id' })
        }
        if (!database.objectStoreNames.contains('meta')) {
          database.createObjectStore('meta', { keyPath: 'key' })
        }

        const posts = transaction.objectStore('posts')
        // v1 indexed 'savedAt', which was a rank rather than a time. The field is now
        // called savedOrder, and 'savedAt' means an actual save timestamp.
        if (posts.indexNames.contains('bySavedAt' as never)) {
          posts.deleteIndex('bySavedAt' as never)
        }
        for (const [name, keyPath] of [
          ['bySavedOrder', 'savedOrder'],
          ['byPostedAt', 'postedAt'],
          ['byIndexedAt', 'indexedAt'],
          ['byAuthor', 'authorKey'],
        ] as const) {
          if (!posts.indexNames.contains(name)) posts.createIndex(name, keyPath)
        }
        if (!posts.indexNames.contains('byTagId')) {
          posts.createIndex('byTagId', 'tagIds', { multiEntry: true })
        }

        const tags = transaction.objectStore('tags')
        if (!tags.indexNames.contains('byLabel')) tags.createIndex('byLabel', 'labelKey')
      },
    })
      // Row migration runs after the open, in an ordinary transaction, rather than inside
      // the versionchange one. Keeping schema changes and data rewrites apart means a slow
      // or failing rewrite can't leave the database un-openable.
      .then(async (db) => {
        await migrateData(db)
        return db
      })

    // A rejected open would otherwise be cached forever and every later call would
    // reject with the same stale error, with no path back to a working database.
    dbPromise.catch(() => { dbPromise = null })
  }
  return dbPromise
}

/** Bring stored rows up to DATA_VERSION. Idempotent, and a no-op once it has run. */
async function migrateData(db: IDBPDatabase<SavedPlusSchema>): Promise<void> {
  const current = ((await db.get('meta', DATA_VERSION_KEY))?.value as number | undefined) ?? 0
  if (current >= DATA_VERSION) return

  const now = Date.now()
  const rows = await db.getAll('posts')
  if (rows.length > 0) {
    const tx = db.transaction('posts', 'readwrite')
    await Promise.all([
      ...rows.map((row) => tx.store.put(migrateRow(row, now))),
      tx.done,
    ])
  }
  await db.put('meta', { key: DATA_VERSION_KEY, value: DATA_VERSION })
  console.info(`[SavedPlus/db] migrated ${rows.length} posts to schema v${DATA_VERSION}`)
}

/**
 * v2 → v3. Additive: no user data is touched, and the only rename is savedAt → savedOrder,
 * which was always a rank rather than a timestamp. postedAt is backfilled from the URN, so
 * every already-indexed post gains an exact publication date without being re-scraped.
 */
function migrateRow(row: StoredPost, now: number): StoredPost {
  const legacy = row as StoredPost & { savedAt?: number }
  const savedOrder =
    typeof legacy.savedOrder === 'number' ? legacy.savedOrder : (legacy.savedAt ?? 0)

  const migrated: StoredPost = {
    ...legacy,
    savedOrder,
    // The v2 `savedAt` was a Date.now()-anchored rank, not a save time. Dropping it is
    // the honest move: a wrong timestamp is worse than a missing one.
    savedAt: typeof legacy.savedOrder === 'number' ? legacy.savedAt : undefined,
    postedAt: legacy.postedAt ?? postedAtFromUrn(legacy.urn, now),
    bodyComplete: legacy.bodyComplete ?? !legacy.bodyTruncated,
    contentType: legacy.contentType ?? 'post',
    firstIndexedAt: legacy.firstIndexedAt ?? legacy.indexedAt ?? now,
    lastSyncedAt: legacy.lastSyncedAt ?? legacy.lastSeenAt ?? now,
    searchBlob: '',
    schemaVersion: 3,
  }
  migrated.searchBlob = makeSearchBlob(migrated)
  return migrated
}

// ── Error channel ────────────────────────────────────────
// Every read and write is guarded. Callers overwhelmingly fire-and-forget these
// (`void putPost(...)`), so an unguarded rejection would surface as an unhandled promise
// rejection in the console and be invisible to the user — including a full disk quota,
// which is the one failure a saved-posts index is actually likely to hit.

export type DbErrorKind = 'quota' | 'blocked' | 'unknown'
export type DbError = { kind: DbErrorKind; op: string; message: string }

const errorListeners = new Set<(e: DbError) => void>()

/** Subscribe to storage failures so the UI can surface them. Returns an unsubscribe fn. */
export function onDbError(cb: (e: DbError) => void): () => void {
  errorListeners.add(cb)
  return () => errorListeners.delete(cb)
}

function classify(err: unknown): DbErrorKind {
  const name = (err as { name?: string } | null)?.name ?? ''
  if (name === 'QuotaExceededError') return 'quota'
  if (name === 'VersionError' || name === 'InvalidStateError') return 'blocked'
  return 'unknown'
}

function report(op: string, err: unknown): void {
  const detail: DbError = {
    kind: classify(err),
    op,
    message: (err as { message?: string } | null)?.message ?? String(err),
  }
  console.error('[SavedPlus/db]', op, 'failed:', err)
  for (const cb of errorListeners) {
    try { cb(detail) } catch { /* a broken listener must not break storage */ }
  }
}

async function read<T>(op: string, fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    report(op, err)
    return fallback
  }
}

async function write(op: string, fn: () => Promise<unknown>): Promise<boolean> {
  try {
    await fn()
    return true
  } catch (err) {
    report(op, err)
    return false
  }
}

// ── Posts ────────────────────────────────────────────────

export async function getAllPosts(): Promise<StoredPost[]> {
  return read('getAllPosts', async () => {
    const db = await getDB()
    return db.getAll('posts')
  }, [])
}

export async function getPost(urn: string): Promise<StoredPost | undefined> {
  return read(`getPost(${urn})`, async () => {
    const db = await getDB()
    return db.get('posts', urn)
  }, undefined)
}

export async function putPost(post: StoredPost): Promise<boolean> {
  return write('putPost', async () => {
    const db = await getDB()
    await db.put('posts', post)
  })
}

export async function putPostsBulk(posts: StoredPost[]): Promise<boolean> {
  if (posts.length === 0) return true
  return write('putPostsBulk', async () => {
    const db = await getDB()
    const tx = db.transaction('posts', 'readwrite')
    await Promise.all([...posts.map((p) => tx.store.put(p)), tx.done])
  })
}

/**
 * Remove rows for good.
 *
 * The only caller is cleanup — merging duplicates and clearing out posts that are dead on
 * LinkedIn — which is why it's separate from `archiveMissing`: everything a *sync* decides
 * is reversible, and this is not.
 */
export async function deletePosts(urns: string[]): Promise<boolean> {
  if (urns.length === 0) return true
  return write('deletePosts', async () => {
    const db = await getDB()
    const tx = db.transaction('posts', 'readwrite')
    await Promise.all([...urns.map((urn) => tx.store.delete(urn)), tx.done])
  })
}

export type UpsertResult = { added: number; updated: number; posts: StoredPost[] }

export type UpsertOptions = {
  now?: number
  /**
   * Let the incoming `savedOrder` win over the stored one.
   *
   * Only a full sweep may set this: it's the only caller that has seen the entire list
   * and can therefore restate every position. An incremental sync has no idea where a
   * post it skipped belongs, so it must leave stored positions alone.
   */
  applyOrder?: boolean
}

/**
 * Fold scraped posts into storage, preserving everything the user owns.
 *
 * This is what a re-index runs through. The previous implementation cleared the entire
 * posts store first, which threw away every read flag and every tag assignment on the
 * way to "refreshing" the index.
 */
export async function upsertPosts(
  incoming: StoredPost[],
  options: UpsertOptions = {},
): Promise<UpsertResult> {
  const { now = Date.now(), applyOrder = false } = options
  const result: UpsertResult = { added: 0, updated: 0, posts: [] }
  if (incoming.length === 0) return result

  await write('upsertPosts', async () => {
    const db = await getDB()
    const tx = db.transaction('posts', 'readwrite')
    for (const post of incoming) {
      const existing = await tx.store.get(post.urn)
      const merged = mergePost(existing, post, now)
      if (existing) {
        result.updated += 1
        if (applyOrder) merged.savedOrder = post.savedOrder
      } else {
        result.added += 1
      }
      result.posts.push(merged)
      await tx.store.put(merged)
    }
    await tx.done
  })

  return result
}

/**
 * Mark every non-archived post that a complete sweep didn't see. Unsaving on LinkedIn
 * shouldn't silently delete the tags and notes attached to that post here, so they're
 * archived rather than dropped.
 */
export async function archiveMissing(seenUrns: Set<string>, now = Date.now()): Promise<StoredPost[]> {
  const archived: StoredPost[] = []
  await write('archiveMissing', async () => {
    const db = await getDB()
    const tx = db.transaction('posts', 'readwrite')
    let cursor = await tx.store.openCursor()
    while (cursor) {
      const post = cursor.value
      if (!post.archivedAt && !seenUrns.has(post.urn)) {
        const next = { ...post, archivedAt: now }
        archived.push(next)
        await cursor.update(next)
      }
      cursor = await cursor.continue()
    }
    await tx.done
  })
  return archived
}

// ── Tags ─────────────────────────────────────────────────

export async function getAllTags(): Promise<Tag[]> {
  return read('getAllTags', async () => {
    const db = await getDB()
    return db.getAll('tags')
  }, [])
}

export async function putTag(tag: Tag): Promise<boolean> {
  return write('putTag', async () => {
    const db = await getDB()
    await db.put('tags', tag)
  })
}

export async function putTagsBulk(tags: Tag[]): Promise<boolean> {
  if (tags.length === 0) return true
  return write('putTagsBulk', async () => {
    const db = await getDB()
    const tx = db.transaction('tags', 'readwrite')
    await Promise.all([...tags.map((t) => tx.store.put(t)), tx.done])
  })
}

export async function deleteTagRow(id: string): Promise<boolean> {
  return write('deleteTagRow', async () => {
    const db = await getDB()
    await db.delete('tags', id)
  })
}

// ── Meta key/value (prefs, onboarded flag, indexed-at timestamps) ──

export async function getMeta<T = unknown>(key: string): Promise<T | undefined> {
  return read(`getMeta(${key})`, async () => {
    const db = await getDB()
    const row = await db.get('meta', key)
    return row?.value as T | undefined
  }, undefined)
}

export async function setMeta(key: string, value: unknown): Promise<boolean> {
  return write(`setMeta(${key})`, async () => {
    const db = await getDB()
    await db.put('meta', { key, value })
  })
}

export async function getAllMeta(): Promise<{ key: string; value: unknown }[]> {
  return read('getAllMeta', async () => {
    const db = await getDB()
    return db.getAll('meta')
  }, [])
}
