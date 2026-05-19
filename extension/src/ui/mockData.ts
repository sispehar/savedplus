/* Mock data for Phase 1 verification only — Phase 2 replaces this with IndexedDB. */

import { avatarFor } from '../lib/avatar'
import type { StoredPost, Tag } from '../types/models'

const NOW = Date.now()
const H = 3_600_000
const D = 86_400_000
const W = 604_800_000

export const MOCK_TAGS: Tag[] = [
  { id: 't-ai',      label: 'AI & LLMs',    labelKey: 'ai & llms',    paletteIdx: 0 },
  { id: 't-react',   label: 'React',        labelKey: 'react',        paletteIdx: 1 },
  { id: 't-sec',     label: 'Security',     labelKey: 'security',     paletteIdx: 2 },
  { id: 't-devops',  label: 'DevOps',       labelKey: 'devops',       paletteIdx: 3 },
  { id: 't-career',  label: 'Career',       labelKey: 'career',       paletteIdx: 4 },
  { id: 't-reading', label: 'Reading list', labelKey: 'reading list', paletteIdx: 5 },
]

function p(
  urn: string,
  author: string,
  role: string,
  body: string,
  opts: Partial<StoredPost> & { ago: number; rel: string } = { ago: 0, rel: 'now' },
): StoredPost {
  const isCompany = opts.isCompany ?? false
  return {
    urn,
    id: urn,
    author,
    authorKey: author.toLowerCase(),
    role,
    network: opts.network,
    isCompany,
    permalink: `https://www.linkedin.com/feed/update/${urn}`,
    body,
    bodyTruncated: false,
    thumbnail: opts.thumbnail,
    linkPreview: opts.linkPreview,
    avatar: avatarFor(author, isCompany),
    relativeTimeAtScrape: opts.rel,
    savedAt: NOW - opts.ago,
    indexedAt: NOW - opts.ago,
    lastSeenAt: NOW,
    tagIds: opts.tagIds ?? [],
    isRead: opts.isRead ?? false,
    schemaVersion: 2,
  }
}

export const MOCK_POSTS: StoredPost[] = [
  p('urn:li:activity:7461466520167206912', 'Mitko Vasilev', 'CTO',
    `I just got my AI boomer moment. I asked my AI agent to install VNC for remote desktop.

It replied: "I'm sorry Mitko, I'm afraid I can't do that. Installing VNC would create a security risk on your system. Instead, may I suggest configuring SSH with X11 forwarding?"

I am now arguing with an LLM about my own threat model. We live in interesting times.`,
    { ago: 3 * H, rel: '3h', network: '2nd', tagIds: ['t-ai'], thumbnail: { kind: 'image', caption: 'terminal screenshot' } }),
  p('urn:li:activity:7460708893422424064', 'Martin Fowler', 'Author of Refactoring, hosts martinfowler.com',
    `When I need to feed an LLM a lot of context, I can write it myself, or I can get an LLM to interview me for it.

The interview approach is faster, more thorough, and surfaces assumptions I'd never write down on my own.`,
    { ago: 2 * D, rel: '2d', network: '3rd+', tagIds: ['t-ai', 't-reading'] }),
  p('urn:li:activity:7460418594338758658', 'Splunk', '789K followers',
    `Stale data creates real risk. ⚠

Exposure Analytics in Splunk Enterprise Security gives security teams a live picture of which assets are exposed, which vulnerabilities are actively exploitable in their environment, and what to remediate first.`,
    { ago: 3 * D, rel: '3d', isCompany: true, tagIds: ['t-sec'], isRead: true, thumbnail: { kind: 'image', caption: 'dashboard screenshot' } }),
  p('urn:li:activity:7459933629893390336', 'Luis V.', 'Sr. Network Security Engineer',
    `During my daily morning reading came across this blog post from Ivan Pepelnjak. Worth the read if you've been wrestling with EVPN-VXLAN in the data center.`,
    { ago: 4 * D, rel: '4d', network: '3rd+', tagIds: ['t-sec', 't-reading'],
      linkPreview: { title: 'MUST READ: The Future of Everything is Lies, I Guess', site: 'blog.ipspace.net' } }),
  p('urn:li:activity:7458765210741370881', 'Dan Abramov', 'Working on React',
    `Server Components aren't trying to replace client components. They're trying to give you a way to put the right code on the right side of the network without having to maintain two parallel APIs.`,
    { ago: 5 * D, rel: '5d', network: '3rd+', tagIds: ['t-react'] }),
  p('urn:li:activity:7458244267686273024', 'Sarah Drasner', 'VP of Engineering',
    `One of the underrated parts of being a senior engineer is knowing when not to refactor.`,
    { ago: 7 * D, rel: '1w', network: '2nd', tagIds: ['t-career'] }),
  p('urn:li:activity:7458464257186299905', 'Stripe', '3.4M followers',
    `New: Adaptive Pricing automatically adjusts checkout currency and pricing for buyers based on their location. Available now in 150+ markets.`,
    { ago: 7 * D, rel: '1w', isCompany: true, tagIds: [], isRead: true, thumbnail: { kind: 'image', caption: 'product launch hero' } }),
  p('urn:li:activity:7457416409791234048', 'Kelsey Hightower', 'Minimalist',
    `Kubernetes is a platform for building platforms. If you're running it raw and wondering why your team is unhappy, that's the answer.`,
    { ago: 7 * D, rel: '1w', network: '3rd+', tagIds: ['t-devops'] }),
  p('urn:li:activity:7458402835731263488', 'Vercel', '248K followers',
    `Next.js Conf 2026 is happening on October 23 in San Francisco — and streaming everywhere.`,
    { ago: 2 * W, rel: '2w', isCompany: true, tagIds: ['t-react'],
      linkPreview: { title: 'Next.js Conf 2026 — Registration', site: 'nextjs.org/conf' } }),
  p('urn:li:activity:7457000000000000001', 'DHH', 'Creator of Ruby on Rails, CTO at 37signals',
    `The web platform got really good while everyone was off chasing frameworks.`,
    { ago: 2 * W, rel: '2w', network: '3rd+', tagIds: ['t-react'], isRead: true }),
  p('urn:li:activity:7457000000000000002', 'Anu Atluru', 'Substack: Working Theorys',
    `Taste is downstream of attention. You develop taste by spending time with things — deliberate, curious time — not by reading takes about them.`,
    { ago: 3 * W, rel: '3w', network: '3rd+', tagIds: ['t-career', 't-reading'] }),
  p('urn:li:activity:7457000000000000003', 'GitHub', '5.2M followers',
    `Copilot Workspace is now generally available. Describe the change you want, review a multi-file plan before any code is written, then run the agent end-to-end with you in the loop at each step.`,
    { ago: 3 * W, rel: '3w', isCompany: true, tagIds: ['t-ai', 't-devops'], isRead: true,
      thumbnail: { kind: 'image', caption: 'feature illustration' } }),
]
