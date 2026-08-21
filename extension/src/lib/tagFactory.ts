/**
 * Tag creation, in one place.
 *
 * Both the in-page UI and the save-capture toast create tags, and they must agree on id
 * generation and palette assignment or the same label ends up as two different tags.
 */

import { putTag } from './db'
import { SP_TAG_PALETTE } from '../ui/palette'
import type { Tag } from '../types/models'

export function makeTagId(label: string): string {
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return `t-${slug || 'tag'}-${Math.random().toString(36).slice(2, 5)}`
}

export function buildTag(label: string, paletteIdx: number, order?: number): Tag {
  return {
    id: makeTagId(label),
    label,
    labelKey: label.toLowerCase(),
    paletteIdx: paletteIdx % SP_TAG_PALETTE.length,
    order,
  }
}

/** Build and persist a tag. */
export async function createTagRecord(label: string, existingCount: number): Promise<Tag> {
  const tag = buildTag(label, existingCount, existingCount)
  await putTag(tag)
  return tag
}

/**
 * Tags in panel order.
 *
 * `order` is absent on every tag created before reordering existed, so it falls back to
 * position — which is what the panel showed before, meaning nothing jumps around the first
 * time this runs. Reordering normalizes the whole list, so the mix is temporary.
 */
export function sortTags(tags: Tag[]): Tag[] {
  return tags
    .map((tag, i) => ({ tag, rank: tag.order ?? i }))
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.tag)
}

/** Renumber from zero, so a reorder leaves no gaps for the next one to trip over. */
export function normalizeTagOrder(tags: Tag[]): Tag[] {
  return tags.map((tag, i) => (tag.order === i ? tag : { ...tag, order: i }))
}
