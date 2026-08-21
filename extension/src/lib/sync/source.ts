/**
 * Source selection.
 *
 * The API route is faster and returns complete post bodies, but it depends on an
 * undocumented endpoint whose queryId rotates on every LinkedIn deploy. The DOM route is
 * slow but works against whatever LinkedIn actually renders.
 *
 * So: try the API, and the moment it can't prove itself, use the DOM. The choice is made
 * per sync, never cached as "broken forever" — a LinkedIn deploy that breaks it today may
 * be fine after the next page load re-captures the request.
 */

import { createApiSource } from './apiSource'
import { createDomSource } from './domSource'
import type { SyncSource } from './types'

export type SourceChoice = {
  source: SyncSource
  /** Why the API route wasn't taken, when it wasn't. */
  fallbackReason?: string
}

export async function chooseSource(preferApi = true): Promise<SourceChoice> {
  if (preferApi) {
    const api = createApiSource()
    try {
      if (await api.isAvailable()) {
        console.info('[SavedPlus/sync] using the LinkedIn API')
        return { source: api }
      }
      return { source: createDomSource(), fallbackReason: 'API probe failed' }
    } catch (err) {
      return { source: createDomSource(), fallbackReason: (err as Error).message }
    }
  }
  return { source: createDomSource(), fallbackReason: 'API disabled in settings' }
}
