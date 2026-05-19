export type Avatar = { initials: string; grad: [string, string]; src?: string }
export type Thumbnail = { kind: 'image' | 'video'; caption: string; src?: string }
export type LinkPreview = { title: string; site: string }

export type StoredPost = {
  urn: string
  id: string
  author: string
  authorKey: string
  role: string
  network?: '2nd' | '3rd+'
  isCompany: boolean
  permalink: string
  body: string
  bodyTruncated: boolean
  thumbnail?: Thumbnail
  linkPreview?: LinkPreview
  avatar: Avatar
  relativeTimeAtScrape: string
  savedAt: number
  indexedAt: number
  lastSeenAt: number
  tagIds: string[]
  isRead: boolean
  schemaVersion: 2
}

export type Tag = {
  id: string
  label: string
  labelKey: string
  paletteIdx: number
}

export type MetaRow = { key: string; value: unknown }

export type PaletteEntry = {
  name: string
  color: string
  bg: string
  ink: string
  border: string
}
