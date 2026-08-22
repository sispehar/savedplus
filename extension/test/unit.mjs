/**
 * Unit tests for the pure parts of Phase 6: the filter model, index hygiene, and the
 * coercion that guards saved views.
 *
 *   npm run test:unit
 *
 * These are the rules that are easiest to get subtly wrong and hardest to see going wrong in
 * a browser — "any of these tags" vs "all of them", which copy of a duplicate keeps the
 * user's notes, whether a flag clears again once the reason for it is gone. The modules are
 * bundled with esbuild and imported, so it's the shipping code being tested, not a copy.
 */

import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(HERE, '..', 'dist-test')

const {
  filterPosts, authorFacets, tagCounts, filterKey, isFilterSaveable, isFilterNarrowed,
  EMPTY_FILTER,
} = await import(path.join(DIST, 'ui', 'filters.js'))
const {
  looksDead, contentKey, findDuplicateGroups, computeHygiene, mergeDuplicateGroup,
} = await import(path.join(DIST, 'lib', 'hygiene.js'))
const { coerceViews, coerceFilter, makeView } = await import(path.join(DIST, 'lib', 'views.js'))

const results = []
const check = (name, pass, detail = '') => {
  results.push(pass)
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}

// ── Fixtures ─────────────────────────────────────────────

const LONG = 'A properly long post body about distributed tracing, spans and sampling, long enough to be worth comparing.'

let n = 0
function post(over = {}) {
  n += 1
  const author = over.author ?? `Author ${n}`
  const body = over.body ?? `${LONG} #${n}`
  const base = {
    urn: over.urn ?? `urn:li:activity:${1000 + n}`,
    id: over.urn ?? `urn:li:activity:${1000 + n}`,
    author,
    authorKey: over.authorKey ?? author.toLowerCase(),
    role: '',
    isCompany: false,
    permalink: `https://www.linkedin.com/feed/update/urn:li:activity:${1000 + n}`,
    body,
    bodyTruncated: false,
    bodyComplete: true,
    avatar: { initials: 'AA', grad: ['#000', '#111'] },
    contentType: 'post',
    relativeTimeAtScrape: '3d',
    savedOrder: 1000 - n,
    firstIndexedAt: 1,
    indexedAt: 1,
    lastSeenAt: 1,
    lastSyncedAt: 1,
    tagIds: [],
    isRead: false,
    schemaVersion: 3,
  }
  const merged = { ...base, ...over }
  merged.searchBlob = [merged.author, merged.role, merged.body, merged.notes ?? '']
    .join(' ').toLowerCase()
  return merged
}

const filter = (over = {}) => ({ ...EMPTY_FILTER, ...over })
const urns = (list) => list.map((p) => p.urn)

// ── Filters: scope ───────────────────────────────────────
{
  const live = post()
  const archived = post({ archivedAt: 123 })
  const dead = post({ deletedOnLinkedIn: true })
  const dupe = post({ duplicateOf: live.urn })
  const all = [live, archived, dead, dupe]

  check('active scope hides archived posts',
    urns(filterPosts(all, filter(), {})).join() === urns([live, dead, dupe]).join())
  check('archive scope shows only archived posts',
    urns(filterPosts(all, filter({ scope: 'archived' }), {})).join() === archived.urn)
  check('dead scope shows only what the hygiene pass flagged',
    urns(filterPosts(all, filter({ scope: 'dead' }), {})).join() === dead.urn)
  check('duplicates scope shows only the copies, not the canonical',
    urns(filterPosts(all, filter({ scope: 'duplicates' }), {})).join() === dupe.urn)
}

// ── Filters: unread, tags, authors, notes ────────────────
{
  const unread = post()
  const read = post({ isRead: true })
  const readDead = post({ isRead: true, deletedOnLinkedIn: true })

  check('unread-only hides read posts in the normal view',
    urns(filterPosts([unread, read], filter({ unreadOnly: true }), {})).join() === unread.urn)
  check('unread-only is ignored in a cleanup view, which is about finding rows',
    urns(filterPosts([readDead], filter({ unreadOnly: true, scope: 'dead' }), {})).join() === readDead.urn)

  const tags = {
    a: { id: 'a', label: 'Deep work', labelKey: 'deep work', paletteIdx: 0 },
    b: { id: 'b', label: 'Hiring', labelKey: 'hiring', paletteIdx: 1 },
  }
  const both = post({ tagIds: ['a', 'b'] })
  const onlyA = post({ tagIds: ['a'] })
  const none = post({ tagIds: [] })
  const lib = [both, onlyA, none]

  check('one tag matches every post carrying it',
    urns(filterPosts(lib, filter({ tagIds: ['a'] }), tags)).join() === urns([both, onlyA]).join())
  check('two tags in "any" mode is a union',
    urns(filterPosts(lib, filter({ tagIds: ['a', 'b'] }), tags)).join() === urns([both, onlyA]).join())
  check('two tags in "all" mode is an intersection',
    urns(filterPosts(lib, filter({ tagIds: ['a', 'b'], tagMode: 'all' }), tags)).join() === both.urn)
  check('the untagged view finds posts with no tags at all',
    urns(filterPosts(lib, filter({ untagged: true }), tags)).join() === none.urn)
  check('searching matches a tag label without it being in the haystack',
    urns(filterPosts(lib, filter({ query: 'hiring' }), tags)).join() === both.urn)

  const noted = post({ notes: 'Send this to Petra before the offsite' })
  check('searching matches a note',
    urns(filterPosts([noted, none], filter({ query: 'petra' }), {})).join() === noted.urn)

  const byAda = post({ author: 'Ada Lovelace', authorKey: 'ada lovelace' })
  const byGrace = post({ author: 'Grace Hopper', authorKey: 'grace hopper' })
  check('several authors are an OR',
    filterPosts([byAda, byGrace, none], filter({ authorKeys: ['ada lovelace', 'grace hopper'] }), {}).length === 2)

  const staged = post({ pendingUnsave: 5 })
  check('the staged-unsave filter layers on top of the scope',
    urns(filterPosts([staged, none], filter({ pendingUnsaveOnly: true }), {})).join() === staged.urn)
}

// ── Filters: facets, counts, keys ────────────────────────
{
  const spelled = [
    post({ author: 'Luis V.', authorKey: 'luis v' }),
    post({ author: 'Luis V.', authorKey: 'luis v' }),
    post({ author: 'Luis V', authorKey: 'luis v' }),
    post({ author: 'Ada', authorKey: 'ada' }),
  ]
  const facets = authorFacets(spelled)
  check('the author facet groups spellings under one key', facets.length === 2,
    facets.map((f) => `${f.label}:${f.count}`).join(' '))
  check('the facet counts every post and prefers the common spelling',
    facets[0].key === 'luis v' && facets[0].count === 3 && facets[0].label === 'Luis V.')
  check('the facet is ordered most-saved first', facets[0].count >= facets[1].count)

  const counted = [
    post({ tagIds: ['a'] }),
    post({ tagIds: ['a', 'b'] }),
    post({ tagIds: ['a'], archivedAt: 9 }),
  ]
  const counts = tagCounts(counted)
  check('tag counts ignore archived posts', counts.a === 2 && counts.b === 1,
    JSON.stringify(counts))

  check('the reveal-window key changes when the filter does',
    filterKey(filter({ tagIds: ['a'] }), 'saved-desc') !== filterKey(filter({ tagIds: ['b'] }), 'saved-desc'))
  check('the reveal-window key changes when the sort does',
    filterKey(filter(), 'saved-desc') !== filterKey(filter(), 'author'))
  check('"unread only" alone is not worth saving as a view',
    !isFilterSaveable(filter({ unreadOnly: true })) && isFilterNarrowed(filter({ unreadOnly: true })))
  check('a tag selection is worth saving as a view', isFilterSaveable(filter({ tagIds: ['a'] })))
}

// ── Hygiene: dead posts ──────────────────────────────────
{
  check('LinkedIn saying the post is gone reads as dead',
    looksDead(post({ body: 'This post is no longer available.' })))
  check('an empty card with no media and no author reads as dead',
    looksDead(post({ body: '   ', author: '', authorKey: '' })))
  check('a normal post does not read as dead', !looksDead(post()))
  check('an empty body with a thumbnail is a media post, not a dead one',
    !looksDead(post({ body: '', author: '', authorKey: '', thumbnail: { kind: 'image', caption: 'x' } })))
}

// ── Hygiene: duplicates ──────────────────────────────────
{
  check('a short body is not fingerprinted at all', contentKey(post({ body: 'Congrats!' })) === null)
  check('whitespace and case do not change the fingerprint',
    contentKey(post({ body: LONG, author: 'A', authorKey: 'a' })) ===
    contentKey(post({ body: `  ${LONG.toUpperCase().replace(/ /g, '\n')}  `, author: 'A', authorKey: 'a' })))

  const plain = post({ urn: 'urn:li:activity:1', body: LONG, authorKey: 'ada', savedOrder: 10 })
  const withData = post({
    urn: 'urn:li:activity:2', body: LONG, authorKey: 'ada', savedOrder: 5,
    tagIds: ['a'], notes: 'the good copy', isRead: true,
  })
  const other = post({ urn: 'urn:li:activity:3', body: `${LONG} but different`, authorKey: 'ada' })
  const sameTextDifferentAuthor = post({ urn: 'urn:li:activity:4', body: LONG, authorKey: 'grace' })
  const shortA = post({ urn: 'urn:li:activity:5', body: 'Congrats!', authorKey: 'ada' })
  const shortB = post({ urn: 'urn:li:activity:6', body: 'Congrats!', authorKey: 'ada' })

  const groups = findDuplicateGroups([plain, withData, other, sameTextDifferentAuthor, shortA, shortB])
  check('the same post twice is one duplicate group', groups.length === 1,
    `${groups.length} groups`)
  check('the copy carrying tags and notes is the one that survives',
    groups[0]?.canonical.urn === 'urn:li:activity:2', groups[0]?.canonical.urn)
  check('the same text by a different author is not a duplicate',
    !groups.some((g) => urns([g.canonical, ...g.copies]).includes('urn:li:activity:4')))
  check('two identical short bodies are not treated as duplicates',
    !groups.some((g) => urns([g.canonical, ...g.copies]).includes('urn:li:activity:5')))

  const merged = mergeDuplicateGroup(groups[0])
  check('merging keeps the tags of both copies', merged.merged.tagIds.includes('a'))
  check('merging removes only the copies', merged.removed.join() === 'urn:li:activity:1')
  check('merging keeps the note and puts it back in the haystack',
    merged.merged.notes.includes('the good copy') && merged.merged.searchBlob.includes('the good copy'))
  check('the survivor is no longer flagged as a duplicate', merged.merged.duplicateOf === undefined)

  const withNotes = mergeDuplicateGroup({
    key: 'k',
    canonical: post({ notes: 'mine', body: LONG, authorKey: 'ada' }),
    copies: [post({ notes: 'theirs', body: LONG, authorKey: 'ada', isRead: true })],
  })
  check('two different notes are both kept, not picked between',
    withNotes.merged.notes.includes('mine') && withNotes.merged.notes.includes('theirs'))
  check('a read mark on either copy marks the survivor read', withNotes.merged.isRead === true)
}

// ── Hygiene: the flag pass ───────────────────────────────
{
  const a = post({ urn: 'urn:li:activity:11', body: LONG, authorKey: 'ada', savedOrder: 9 })
  const b = post({ urn: 'urn:li:activity:12', body: LONG, authorKey: 'ada', savedOrder: 3 })
  const gone = post({ urn: 'urn:li:activity:13', body: 'This post is no longer available.' })
  const fine = post({ urn: 'urn:li:activity:14' })

  const first = computeHygiene([a, b, gone, fine])
  check('the pass flags dead posts and duplicate copies',
    first.deadCount === 1 && first.duplicateCount === 1,
    `dead=${first.deadCount} dupes=${first.duplicateCount}`)
  check('only the rows whose flags changed are written', first.changed.length === 2,
    `${first.changed.length} rows`)

  // Apply the flags, then run again: a clean index must cost zero writes.
  const applied = [a, b, gone, fine].map((p) => first.changed.find((c) => c.urn === p.urn) ?? p)
  const second = computeHygiene(applied)
  check('the pass is idempotent — a second run writes nothing', second.changed.length === 0,
    `${second.changed.length} rows`)

  // The reason for a flag goes away: the flag has to go with it.
  const revived = applied.map((p) =>
    p.urn === 'urn:li:activity:13' ? { ...p, body: 'It came back, with a real body this time.' } : p)
  const third = computeHygiene(revived.filter((p) => p.urn !== 'urn:li:activity:12'))
  const clearedDead = third.changed.find((c) => c.urn === 'urn:li:activity:13')
  const clearedDupe = third.changed.find((c) => c.urn === 'urn:li:activity:11')
  check('a re-scraped post stops being flagged dead', clearedDead?.deletedOnLinkedIn === false)
  check('a post whose twin is gone stops being flagged a duplicate',
    clearedDupe === undefined || clearedDupe.duplicateOf === undefined)
}

// ── Saved views: coercion ────────────────────────────────
{
  check('a nameless view row is dropped', coerceViews([{ id: 'x', filter: {} }]).length === 0)
  check('a non-array is not a view list', coerceViews('nope').length === 0)

  const [view] = coerceViews([{ name: '  Reading queue  ', filter: { tagIds: ['a', 7], tagMode: 'nonsense' }, sort: 'made-up' }])
  check('a view name is trimmed', view.name === 'Reading queue')
  check('non-string tag ids are dropped', view.filter.tagIds.join() === 'a')
  check('an unknown tag mode falls back to "any"', view.filter.tagMode === 'any')
  check('an unknown sort key falls back to the default', view.sort === 'saved-desc')
  check('a missing id is generated', typeof view.id === 'string' && view.id.startsWith('v-'))

  check('a garbage filter coerces to the empty one',
    JSON.stringify(coerceFilter(42)) === JSON.stringify(EMPTY_FILTER))
  check('an unknown scope coerces to active', coerceFilter({ scope: 'wat' }).scope === 'active')

  const snapshot = makeView('Snapshot', filter({ tagIds: ['a'] }), 'author')
  snapshot.filter.tagIds.push('b')
  check('a saved view snapshots the filter rather than referencing it',
    makeView('Snapshot', filter({ tagIds: ['a'] }), 'author').filter.tagIds.join() === 'a')
}

// ── Token contrast ───────────────────────────────────────
//
// Parsed out of tokens.css rather than hardcoded, so the check is against what ships. This
// exists because the muted end of the ramp was well below AA for a long time without anyone
// noticing — --ink-4 sat at 2.13:1 against the surfaces it was actually painted on — and a
// darkened token is exactly the kind of thing a later "let's soften that a bit" undoes.
//
// Measured worst-case across every surface token in the same theme, since these are used on
// all of them. --ink-2/3/4 carry text (4.5:1); --ink-5 is only ever an icon (3:1).
// The popup is checked as well as the shell: it runs on the extension origin, shares no
// stylesheet, and therefore keeps a hand-maintained copy of the same ramp — which is exactly
// the kind of duplicate that drifts.
{
  const fs = await import('node:fs')

  const SHEETS = [
    // [label, path, the selector that starts the dark block]
    ['shell', ['src', 'styles', 'tokens.css'], /:host\(\[data-sp-theme='dark'\]\)/],
    ['popup', ['src', 'popup', 'popup.css'], /@media \(prefers-color-scheme: dark\)/],
  ]

  const readTokens = (text) => {
    const out = {}
    for (const [, name, hex] of text.matchAll(/--(ink[\w-]*|surface[\w-]*|bg):\s*(#[0-9a-f]{6})/gi)) {
      out[name] = hex
    }
    return out
  }

  const luminance = (hex) => {
    const channels = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
  }
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
  }

  for (const [label, segments, darkStart] of SHEETS) {
    const css = fs.readFileSync(path.join(HERE, '..', ...segments), 'utf8')
    const blocks = css.split(darkStart)
    for (const [theme, text] of [['light', blocks[0]], ['dark', blocks[1] ?? '']]) {
      const tokens = readTokens(text)
      const surfaces = Object.entries(tokens)
        .filter(([k]) => k === 'bg' || k.startsWith('surface'))
        .map(([, hex]) => hex)
      if (surfaces.length === 0) {
        check(`${label}/${theme}: surface tokens found`, false, 'none parsed — did the file change shape?')
        continue
      }
      // --ink-5 exists only in the shell's ramp; a missing token is skipped, not failed.
      for (const [token, min] of [['ink-2', 4.5], ['ink-3', 4.5], ['ink-4', 4.5], ['ink-5', 3]]) {
        const hex = tokens[token]
        if (!hex) continue
        const worst = Math.min(...surfaces.map((s) => contrast(hex, s)))
        check(
          `${label}/${theme}: --${token} clears ${min}:1 on every surface`,
          worst >= min,
          `${hex} → ${worst.toFixed(2)}:1`,
        )
      }
    }
  }
}

const failed = results.filter((r) => !r).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed ? 1 : 0)
