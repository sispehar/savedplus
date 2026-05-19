// Parse and format LinkedIn-style relative time strings: "3h", "2d", "1w", "3w", "1mo", "1y", "now"

const UNITS_MS: Record<string, number> = {
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
  mo: 2_592_000_000, // 30d approx
  y: 31_536_000_000, // 365d approx
}

const UNIT_ORDER: [string, number][] = [
  ['y', UNITS_MS.y],
  ['mo', UNITS_MS.mo],
  ['w', UNITS_MS.w],
  ['d', UNITS_MS.d],
  ['h', UNITS_MS.h],
  ['m', UNITS_MS.m],
  ['s', UNITS_MS.s],
]

/** "3h" → now - 3h (ms). Unknown patterns return now. */
export function parseRelative(rel: string, now: number): number {
  const s = rel.trim().toLowerCase()
  if (!s || s === 'now') return now
  const m = s.match(/^(\d+)\s*(s|m|h|d|w|mo|y)$/i)
  if (!m) return now
  const n = Number(m[1])
  const unit = m[2].toLowerCase()
  const ms = UNITS_MS[unit] ?? 0
  return now - n * ms
}

/** Reverse: render an epoch ms into "3h"/"2d"/etc. */
export function formatRelative(savedAt: number, now: number): string {
  const diff = Math.max(0, now - savedAt)
  for (const [unit, msPer] of UNIT_ORDER) {
    if (diff >= msPer) {
      const n = Math.max(1, Math.floor(diff / msPer))
      return `${n}${unit}`
    }
  }
  return 'now'
}
