import type { Avatar } from '../types/models'

function fnv1a(str: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

function hslHex(hue: number, sat: number, lite: number): string {
  // sat, lite in %
  const s = sat / 100
  const l = lite / 100
  const c = (1 - Math.abs(2 * l - 1)) * s
  const hp = (hue % 360) / 60
  const x = c * (1 - Math.abs((hp % 2) - 1))
  let r = 0, g = 0, b = 0
  if (hp < 1) { r = c; g = x }
  else if (hp < 2) { r = x; g = c }
  else if (hp < 3) { g = c; b = x }
  else if (hp < 4) { g = x; b = c }
  else if (hp < 5) { r = x; b = c }
  else { r = c; b = x }
  const m = l - c / 2
  const toHex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

export function computeInitials(name: string, isCompany: boolean): string {
  const trimmed = name.trim()
  if (!trimmed) return '?'
  if (isCompany) {
    // First two non-space characters, capitalize
    const compact = trimmed.replace(/\s+/g, '')
    return (compact[0] + (compact[1] ?? '')).toUpperCase()
  }
  const parts = trimmed.split(/\s+/).filter(Boolean)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

/** Deterministic, never-broken avatar from the author's name. */
export function avatarFor(name: string, isCompany: boolean): Avatar {
  const initials = computeInitials(name, isCompany)
  const h = fnv1a(name.toLowerCase())
  const hue = h % 360
  const c1 = hslHex(hue, 38, 48)
  const c2 = hslHex(hue, 42, 28)
  return { initials, grad: [c1, c2] }
}
