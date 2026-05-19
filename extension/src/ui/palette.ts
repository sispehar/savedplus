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
