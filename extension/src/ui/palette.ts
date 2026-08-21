import type { PaletteEntry, Tag } from '../types/models'

export const SP_TAG_PALETTE: PaletteEntry[] = [
  { name: 'emerald', color: '#0e7c66', bg: '#def0eb', ink: '#08493c', border: '#bfe0d6' },
  { name: 'indigo',  color: '#4f46e5', bg: '#e7e5fb', ink: '#26239e', border: '#cdc9f5' },
  { name: 'rose',    color: '#c1366e', bg: '#fce4ec', ink: '#7a1e44', border: '#f3c4d3' },
  { name: 'amber',   color: '#b95620', bg: '#fbe6d2', ink: '#6f3210', border: '#f0cda3' },
  { name: 'violet',  color: '#7c3aed', bg: '#efe5fc', ink: '#4c1d95', border: '#d8c4f5' },
  { name: 'slate',   color: '#475569', bg: '#e7eaef', ink: '#1e293b', border: '#c9cfd8' },
  { name: 'teal',    color: '#0e7490', bg: '#d6eef3', ink: '#073e4e', border: '#a8d8e3' },
  { name: 'lime',    color: '#557a16', bg: '#e8f1cf', ink: '#324a08', border: '#cbdfa1' },
]

const SP_NEUTRAL_PALETTE: PaletteEntry = SP_TAG_PALETTE[5] // slate

export type TagColorMode = 'auto' | 'neutral'

export function spGetPalette(tag: Tag | null | undefined, mode: TagColorMode): PaletteEntry {
  if (mode === 'neutral') return SP_NEUTRAL_PALETTE
  return SP_TAG_PALETTE[(tag?.paletteIdx ?? 0) % SP_TAG_PALETTE.length]
}

/** Accent ramps offered in settings, as designed in design/app.jsx:15-18. */
export type AccentRamp = { name: string; accent: string; tone: string; soft: string; tint: string }

export const SP_ACCENTS: Record<string, AccentRamp> = {
  '#0e7c66': { name: 'Emerald', accent: '#0e7c66', tone: '#0a5d4d', soft: '#bfe0d6', tint: '#def0eb' },
  '#4f46e5': { name: 'Indigo', accent: '#4f46e5', tone: '#26239e', soft: '#cdc9f5', tint: '#e7e5fb' },
  '#b95620': { name: 'Amber', accent: '#b95620', tone: '#6f3210', soft: '#f0cda3', tint: '#fbe6d2' },
  '#0e7490': { name: 'Teal', accent: '#0e7490', tone: '#073e4e', soft: '#a8d8e3', tint: '#d6eef3' },
}

/**
 * Dark-mode ramps. The light ones are dark inks on pale tints, which invert badly:
 * `--accent-ink` has to be legible *on* a dark surface, not on a pale one.
 */
export const SP_ACCENTS_DARK: Record<string, AccentRamp> = {
  '#0e7c66': { name: 'Emerald', accent: '#3fbb9d', tone: '#6fd3ba', soft: '#1e4a40', tint: '#17322c' },
  '#4f46e5': { name: 'Indigo', accent: '#8b83f5', tone: '#aaa4f8', soft: '#2e2a63', tint: '#211e47' },
  '#b95620': { name: 'Amber', accent: '#e08a4e', tone: '#eda877', soft: '#4d3018', tint: '#372211' },
  '#0e7490': { name: 'Teal', accent: '#46acc8', tone: '#74c4d9', soft: '#1b4351', tint: '#142f3a' },
}

export function spGetAccent(accent: string, theme: 'light' | 'dark'): AccentRamp {
  const table = theme === 'dark' ? SP_ACCENTS_DARK : SP_ACCENTS
  return table[accent] ?? table['#0e7c66']
}
