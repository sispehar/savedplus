import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { StoredPost, Tag } from '../types/models'

export interface SavedPlusSchema extends DBSchema {
  posts: {
    key: string // urn
    value: StoredPost
    indexes: {
      bySavedAt: number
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
const DB_VERSION = 1

let dbPromise: Promise<IDBPDatabase<SavedPlusSchema>> | null = null

export function getDB(): Promise<IDBPDatabase<SavedPlusSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<SavedPlusSchema>(DB_NAME, DB_VERSION, {
      upgrade(database, oldVersion) {
        if (oldVersion < 1) {
          const posts = database.createObjectStore('posts', { keyPath: 'urn' })
          posts.createIndex('bySavedAt', 'savedAt')
          posts.createIndex('byIndexedAt', 'indexedAt')
          posts.createIndex('byAuthor', 'authorKey')
          posts.createIndex('byTagId', 'tagIds', { multiEntry: true })

          const tags = database.createObjectStore('tags', { keyPath: 'id' })
          tags.createIndex('byLabel', 'labelKey')

          database.createObjectStore('meta', { keyPath: 'key' })
        }
      },
    })
  }
  return dbPromise
}

/** Reset the cached connection. Tests + reset flows. */
export function _resetDb(): void {
  dbPromise = null
}

// ── Posts ────────────────────────────────────────────────

export async function getAllPosts(): Promise<StoredPost[]> {
  const db = await getDB()
  return db.getAll('posts')
}

export async function putPost(post: StoredPost): Promise<void> {
  const db = await getDB()
  await db.put('posts', post)
}

export async function putPostsBulk(posts: StoredPost[]): Promise<void> {
  if (posts.length === 0) return
  const db = await getDB()
  const tx = db.transaction('posts', 'readwrite')
  await Promise.all([...posts.map((p) => tx.store.put(p)), tx.done])
}

export async function countPosts(): Promise<number> {
  const db = await getDB()
  return db.count('posts')
}

// ── Tags ─────────────────────────────────────────────────

export async function getAllTags(): Promise<Tag[]> {
  const db = await getDB()
  return db.getAll('tags')
}

export async function putTag(tag: Tag): Promise<void> {
  const db = await getDB()
  await db.put('tags', tag)
}

export async function deleteTagRow(id: string): Promise<void> {
  const db = await getDB()
  await db.delete('tags', id)
}

// ── Meta key/value (prefs, onboarded flag, indexed-at timestamps) ──

export async function getMeta<T = unknown>(key: string): Promise<T | undefined> {
  const db = await getDB()
  const row = await db.get('meta', key)
  return row?.value as T | undefined
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  const db = await getDB()
  await db.put('meta', { key, value })
}
