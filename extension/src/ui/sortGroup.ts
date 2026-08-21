import type { SortKey } from '../lib/prefs'
import type { StoredPost } from '../types/models'

/**
 * Sorting.
 *
 * `savedOrder` is a rank, not a time — it reproduces LinkedIn's save order. `postedAt` is
 * a real timestamp decoded from the URN, which is why sorting by publication date became
 * possible at all.
 */
export function sortPosts(posts: StoredPost[], key: SortKey): StoredPost[] {
  const out = [...posts]
  switch (key) {
    case 'saved-desc':
      return out.sort((a, b) => b.savedOrder - a.savedOrder)
    case 'saved-asc':
      return out.sort((a, b) => a.savedOrder - b.savedOrder)
    case 'posted-desc':
      // Posts with no decodable date sort last rather than jumping to the top.
      return out.sort((a, b) => (b.postedAt ?? 0) - (a.postedAt ?? 0))
    case 'posted-asc':
      return out.sort((a, b) => (a.postedAt ?? Infinity) - (b.postedAt ?? Infinity))
    case 'author':
      return out.sort((a, b) => a.authorKey.localeCompare(b.authorKey) || b.savedOrder - a.savedOrder)
    case 'longest':
      return out.sort((a, b) => b.body.length - a.body.length)
    default:
      return out
  }
}

export type PostGroup = { key: string; label: string; posts: StoredPost[] }

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

function startOfDay(ts: number): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** Bucket label for a publication time, relative to now. */
function bucketFor(postedAt: number | undefined, now: number): { key: string; label: string } {
  if (!postedAt) return { key: 'unknown', label: 'Date unknown' }

  const today = startOfDay(now)
  const day = 86_400_000
  if (postedAt >= today) return { key: 'today', label: 'Today' }
  if (postedAt >= today - day) return { key: 'yesterday', label: 'Yesterday' }
  if (postedAt >= today - 7 * day) return { key: 'week', label: 'This week' }
  if (postedAt >= today - 30 * day) return { key: 'month', label: 'This month' }

  const d = new Date(postedAt)
  const nowYear = new Date(now).getFullYear()
  if (d.getFullYear() === nowYear) {
    return { key: `m-${d.getFullYear()}-${d.getMonth()}`, label: MONTHS[d.getMonth()] }
  }
  return { key: `y-${d.getFullYear()}`, label: String(d.getFullYear()) }
}

/**
 * Split an already-sorted list into date sections, preserving order.
 *
 * The section-header styling for this (`.divider-label`) was designed in the prototype
 * and never rendered — there was no date to group by until the URN decoder existed.
 */
export function groupPostsByDate(posts: StoredPost[], now = Date.now()): PostGroup[] {
  const groups: PostGroup[] = []
  let current: PostGroup | null = null
  for (const post of posts) {
    const bucket = bucketFor(post.postedAt, now)
    if (!current || current.key !== bucket.key) {
      current = { key: bucket.key, label: bucket.label, posts: [] }
      groups.push(current)
    }
    current.posts.push(post)
  }
  return groups
}

/** "3d" / "2mo" / "1y" from a real timestamp, for display next to a post. */
export function formatAge(postedAt: number | undefined, now = Date.now()): string {
  if (!postedAt) return ''
  const diff = Math.max(0, now - postedAt)
  const m = Math.floor(diff / 60_000)
  if (m < 1) return 'now'
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h`
  const d = Math.floor(h / 24)
  if (d < 7) return `${d}d`
  const w = Math.floor(d / 7)
  if (d < 30) return `${w}w`
  const mo = Math.floor(d / 30)
  if (mo < 12) return `${mo}mo`
  return `${Math.floor(d / 365)}y`
}
