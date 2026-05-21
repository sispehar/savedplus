/**
 * Typed wrappers around chrome.storage.local — the coordination layer between the
 * content script (runs on linkedin.com origin) and the popup (runs on the extension
 * origin). IndexedDB can't be shared across these origins, so chrome.storage.local is
 * the natural choice. onChanged events give us cross-context reactivity.
 */

export type SpStats = {
  total: number
  unread: number
  tagged: number
  tagCount: number
}

const K_DISABLED = 'disabled'
const K_STATS = 'stats'
const K_LAST_INDEXED_AT = 'lastIndexedAt'

export async function getDisabled(): Promise<boolean> {
  const r = await chrome.storage.local.get(K_DISABLED)
  return !!r[K_DISABLED]
}

export async function setDisabled(v: boolean): Promise<void> {
  await chrome.storage.local.set({ [K_DISABLED]: v })
}

export function onDisabledChange(cb: (next: boolean) => void): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    area: chrome.storage.AreaName,
  ) => {
    if (area !== 'local' || !(K_DISABLED in changes)) return
    cb(!!changes[K_DISABLED].newValue)
  }
  chrome.storage.onChanged.addListener(listener)
  return () => chrome.storage.onChanged.removeListener(listener)
}

export async function getStats(): Promise<SpStats | undefined> {
  const r = await chrome.storage.local.get(K_STATS)
  return r[K_STATS] as SpStats | undefined
}

export async function setStats(stats: SpStats): Promise<void> {
  await chrome.storage.local.set({ [K_STATS]: stats })
}

export async function getLastIndexedAt(): Promise<number | undefined> {
  const r = await chrome.storage.local.get(K_LAST_INDEXED_AT)
  return r[K_LAST_INDEXED_AT] as number | undefined
}

export async function setLastIndexedAt(ts: number): Promise<void> {
  await chrome.storage.local.set({ [K_LAST_INDEXED_AT]: ts })
}

/** Subscribe to any change in the popup-relevant keys (stats, lastIndexedAt, disabled).
 *  Used by the popup to live-update while open. */
export function onPopupStateChange(
  cb: (
    next: Partial<{ disabled: boolean; stats: SpStats; lastIndexedAt: number }>,
  ) => void,
): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    area: chrome.storage.AreaName,
  ) => {
    if (area !== 'local') return
    const next: Partial<{ disabled: boolean; stats: SpStats; lastIndexedAt: number }> = {}
    if (K_DISABLED in changes) next.disabled = !!changes[K_DISABLED].newValue
    if (K_STATS in changes) next.stats = changes[K_STATS].newValue as SpStats
    if (K_LAST_INDEXED_AT in changes) next.lastIndexedAt = changes[K_LAST_INDEXED_AT].newValue as number
    if (Object.keys(next).length > 0) cb(next)
  }
  chrome.storage.onChanged.addListener(listener)
  return () => chrome.storage.onChanged.removeListener(listener)
}
