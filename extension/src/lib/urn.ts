/**
 * LinkedIn activity URNs carry their own publication time.
 *
 * The numeric id is snowflake-shaped: the top 41 bits are epoch milliseconds. Checked
 * against real cards — `urn:li:activity:7460418594338758658` decodes to 2026-05-13T20:00Z,
 * and that card displayed "3d" on 2026-05-16.
 *
 * This is worth more than it looks. The scraper can only read LinkedIn's rendered "3d" /
 * "2w" string, which is coarse, frozen at scrape time, and useless for sorting. The URN
 * gives an exact timestamp for free, for every post already stored, with no network call
 * and no re-scrape.
 */

const ACTIVITY_ID_RE = /urn:li:(?:activity|share|ugcPost):(\d+)/

// LinkedIn's id epoch is well after this; anything earlier means we misread the format.
const MIN_PLAUSIBLE = Date.UTC(2010, 0, 1)

export function postedAtFromUrn(urn: string, now: number = Date.now()): number | undefined {
  const m = ACTIVITY_ID_RE.exec(urn)
  if (!m) return undefined
  try {
    const ts = Number(BigInt(m[1]) >> 22n)
    // A day of slack for clock skew between us and LinkedIn.
    if (ts < MIN_PLAUSIBLE || ts > now + 86_400_000) return undefined
    return ts
  } catch {
    return undefined
  }
}
