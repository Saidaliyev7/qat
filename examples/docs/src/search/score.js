// Client-side search over the index plugins/docs.js builds (one entry per section: page title,
// heading, text). Every query word must match; a match in a heading weighs most, then the page
// title, then the text (more occurrences count, with diminishing returns). A whole word beats a
// prefix, a prefix beats a match inside a word; the whole query as a phrase earns a bonus.

/** lowercase words, accents folded (so "ozel" finds "özel"): letters, digits, `_` and `$` */
export const words = (s) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .match(/[\p{L}\p{N}_$]+/gu) ?? []

/** the index with its fields tokenized once */
export function prepare(index) {
  return index.map((e) => ({ ...e, _h: words(e.heading), _p: words(e.page), _t: words(e.text), _hl: e.heading.toLowerCase(), _tl: e.text.toLowerCase() }))
}

/** how well `term` matches a list of words: 3 a whole word, 2 a prefix, 1 inside a word (≥ 3 letters), 0 none */
const fit = (list, term) => {
  let best = 0
  for (const w of list) {
    if (w === term) return 3
    if (w.startsWith(term)) best = 2
    else if (best < 1 && term.length >= 3 && w.includes(term)) best = 1
  }
  return best
}
/** how often `term` starts a word of the text */
const hits = (list, term) => {
  let n = 0
  for (const w of list) if (w.startsWith(term)) n++
  return n
}

/** one entry's score for the query's words (0: some word does not match) */
export function score(entry, terms, phrase = '') {
  let total = 0
  for (const term of terms) {
    const h = fit(entry._h, term)
    const p = fit(entry._p, term)
    const n = hits(entry._t, term)
    const inText = n ? 1 + Math.log2(n) : fit(entry._t, term) ? 0.5 : 0
    if (!h && !p && !inText) return 0
    total += h * 4 + p * 2 + Math.min(inText, 5)
  }
  if (phrase && terms.length > 1) {
    if (entry._hl.includes(phrase)) total += 10
    else if (entry._tl.includes(phrase)) total += 4
  }
  // a page's intro (no heading) stands for the page: a small bonus, so the page outranks its own sections on a tie
  if (!entry.heading) total += 0.5
  return total
}

/** the best `limit` entries for `query`, best first (ties keep the index's order) */
export function search(prepared, query, limit = 8) {
  const terms = [...new Set(words(query))]
  if (!terms.length) return []
  const phrase = query.trim().toLowerCase().replace(/\s+/g, ' ')
  const scored = []
  prepared.forEach((e, i) => {
    const s = score(e, terms, phrase)
    if (s > 0) scored.push([s, i, e])
  })
  scored.sort((a, b) => b[0] - a[0] || a[1] - b[1])
  return scored.slice(0, limit).map(([s, , e]) => ({ slug: e.slug, id: e.id, page: e.page, heading: e.heading, score: s, snippet: snippet(e.text, terms) }))
}

/**
 * A short excerpt around the first matching word, as parts to render: [{ text, hit }].
 * (Text, never HTML: the page renders each part as a text node.)
 */
export function snippet(text, terms, width = 140) {
  const lower = text.toLowerCase()
  let at = -1
  for (const t of terms) {
    const i = lower.search(new RegExp('(^|[^\\p{L}\\p{N}_$])' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'u'))
    if (i >= 0 && (at < 0 || i < at)) at = i
  }
  const start = Math.max(0, at - 40)
  let part = text.slice(start, start + width)
  if (start > 0) part = '…' + part.replace(/^\S*\s/, '')
  if (start + width < text.length) part = part.replace(/\s\S*$/, '') + '…'
  const re = new RegExp('(' + terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'giu')
  const parts = []
  let last = 0
  for (const m of part.matchAll(re)) {
    if (m.index > last) parts.push({ text: part.slice(last, m.index), hit: false })
    parts.push({ text: m[0], hit: true })
    last = m.index + m[0].length
  }
  if (last < part.length) parts.push({ text: part.slice(last), hit: false })
  return parts
}

/**
 * the URL of a result (a route of the site, as `<a href>` takes it)
 * @returns {`/${string}`}
 */
export const hrefOf = (r) => (r.slug === 'README' ? '/docs' : '/' + r.slug) + (r.id ? '#' + r.id : '')
