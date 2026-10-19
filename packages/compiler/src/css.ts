/**
 * Scoped `<style>` (SPEC §7, fix prompt B6): attribute-selector scoping on the last compound selector
 * of every complex selector (Vue's strategy), `:global()`, `:deep()`, renamed `@keyframes`;
 * `scope="native"` wraps the CSS in `@scope` instead.
 */

const RECURSE = /^@(media|supports|container|layer|document|starting-style)\b/i
const KEYFRAMES = /^@(-webkit-|-moz-)?keyframes\s+([^\s{]+)/i

/** FNV-1a of the file path, base36, 6 chars */
export function hash(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return ((h >>> 0).toString(36) + '000000').slice(0, 6)
}

export function scopeCSS(css: string, id: string, native = false): string {
  const attr = `[${id}]`
  if (native) return `@scope (${attr}) {\n${css.trim()}\n}`
  const suffix = id.slice(2)
  // pass 1: keyframe names
  const names = new Set<string>()
  css.replace(/@(?:-webkit-|-moz-)?keyframes\s+([^\s{]+)/gi, (_, n) => (names.add(n), ''))
  return rules(css, attr, names, suffix).trim()
}

/** process a sequence of rules */
function rules(css: string, attr: string, names: Set<string>, suffix: string): string {
  let out = ''
  let i = 0
  while (i < css.length) {
    // comments and whitespace pass through
    if (css.startsWith('/*', i)) {
      const e = css.indexOf('*/', i + 2)
      const end = e < 0 ? css.length : e + 2
      out += css.slice(i, end)
      i = end
      continue
    }
    if (/\s/.test(css[i])) {
      out += css[i++]
      continue
    }
    // prelude up to `{` or `;`
    const start = i
    let depth = 0
    let quote = ''
    while (i < css.length) {
      const c = css[i]
      if (quote) {
        if (c === '\\') i++
        else if (c === quote) quote = ''
      } else if (c === '"' || c === "'") quote = c
      else if (c === '(' || c === '[') depth++
      else if (c === ')' || c === ']') depth--
      else if (depth === 0 && (c === '{' || c === ';')) break
      i++
    }
    const prelude = css.slice(start, i)
    if (css[i] === ';' || i >= css.length) {
      out += prelude + (css[i] ?? '')
      i++
      continue
    }
    // block
    const blockStart = i + 1
    const blockEnd = matching(css, i)
    const body = css.slice(blockStart, blockEnd)
    i = blockEnd + 1
    const p = prelude.trim()
    const kf = KEYFRAMES.exec(p)
    if (kf) out += prelude.replace(/(keyframes\s+)([^\s{]+)/i, `$1$2-${suffix}`) + '{' + body + '}'
    else if (RECURSE.test(p)) out += prelude + '{' + rules(body, attr, names, suffix) + '}'
    else if (p.startsWith('@')) out += prelude + '{' + body + '}'
    else out += scopeSelectorList(prelude, attr) + '{' + block(body, attr, names, suffix) + '}'
  }
  return out
}

function matching(css: string, open: number): number {
  let depth = 0
  let quote = ''
  for (let i = open; i < css.length; i++) {
    const c = css[i]
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = ''
    } else if (c === '"' || c === "'") quote = c
    else if (css.startsWith('/*', i)) i = css.indexOf('*/', i + 2) + 1 || css.length
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return i
  }
  return css.length
}

/**
 * A rule's body: declarations and, with CSS nesting, nested rules and at-rules. A nested selector
 * without `&` is an implicit descendant, so its last compound is scoped; one whose last compound
 * contains `&` refers back to the (already scoped) parent and is left alone.
 */
function block(css: string, attr: string, names: Set<string>, suffix: string): string {
  let out = ''
  let i = 0
  while (i < css.length) {
    const start = i
    let depth = 0
    let quote = ''
    while (i < css.length) {
      const c = css[i]
      if (quote) {
        if (c === '\\') i++
        else if (c === quote) quote = ''
      } else if (c === '"' || c === "'") quote = c
      else if (css.startsWith('/*', i)) i = (css.indexOf('*/', i + 2) + 1 || css.length) - 1
      else if (c === '(' || c === '[') depth++
      else if (c === ')' || c === ']') depth--
      else if (depth === 0 && (c === '{' || c === ';')) break
      i++
    }
    const chunk = css.slice(start, i)
    if (css[i] !== '{') {
      out += declarations(chunk + (css[i] ?? ''), names, suffix)
      i++
      continue
    }
    const end = matching(css, i)
    const body = css.slice(i + 1, end)
    const p = chunk.trim()
    if (RECURSE.test(p)) out += chunk + '{' + block(body, attr, names, suffix) + '}'
    else if (p.startsWith('@')) out += chunk + '{' + body + '}'
    else out += scopeNested(chunk, attr) + '{' + block(body, attr, names, suffix) + '}'
    i = end + 1
  }
  return out
}

function scopeNested(list: string, attr: string): string {
  return splitTop(list, ',')
    .map((sel) => {
      const lead = /^\s*/.exec(sel)![0]
      const trail = /\s*$/.exec(sel)![0]
      const t = sel.trim()
      return lead + (t.slice(lastCompoundStart(t)).includes('&') ? t : scopeSelector(t, attr)) + trail
    })
    .join(',')
}

/** rename animation references to scoped keyframes */
function declarations(body: string, names: Set<string>, suffix: string): string {
  if (!names.size) return body
  return body.replace(/(^|[;{\s])(animation(?:-name)?\s*:)([^;}]*)/gi, (_, pre, prop, value) =>
    pre + prop + value.replace(/[\w-]+/g, (w: string) => (names.has(w) ? w + '-' + suffix : w)),
  )
}

/** split on top-level occurrences of `sep` */
function splitTop(s: string, sep: string): string[] {
  const parts: string[] = []
  let depth = 0
  let quote = ''
  let last = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = ''
    } else if (c === '"' || c === "'") quote = c
    else if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (depth === 0 && c === sep) {
      parts.push(s.slice(last, i))
      last = i + 1
    }
  }
  parts.push(s.slice(last))
  return parts
}

export function scopeSelectorList(list: string, attr: string): string {
  return splitTop(list, ',')
    .map((sel) => {
      const lead = /^\s*/.exec(sel)![0]
      const trail = /\s*$/.exec(sel)![0]
      return lead + scopeSelector(sel.trim(), attr) + trail
    })
    .join(',')
}

/** scope one complex selector */
export function scopeSelector(sel: string, attr: string): string {
  if (sel.includes(':global(')) {
    // only the :global(…) parts are unscoped; a last compound outside them is still scoped
    if (/:global\([^]*\)\s*$/.test(sel) && lastCompoundStart(sel) >= sel.lastIndexOf(':global(')) return unwrap(sel, ':global(')
    const g = unwrap(sel, ':global(')
    return scopeCompound(g, attr)
  }
  const deep = sel.indexOf(':deep(')
  if (deep >= 0) {
    const before = sel.slice(0, deep).replace(/\s+$/, '')
    const inner = unwrap(sel.slice(deep), ':deep(')
    return (before ? scopeCompound(before, attr) : attr) + ' ' + inner
  }
  return scopeCompound(sel, attr)
}

/** replace `fn(x)` with `x` everywhere */
function unwrap(sel: string, fn: string): string {
  let out = sel
  for (let k = out.indexOf(fn); k >= 0; k = out.indexOf(fn)) {
    let depth = 0
    let e = k + fn.length - 1
    for (; e < out.length; e++) {
      if (out[e] === '(') depth++
      else if (out[e] === ')' && --depth === 0) break
    }
    out = out.slice(0, k) + out.slice(k + fn.length, e) + out.slice(e + 1)
  }
  return out
}

/** where the last compound selector starts (after the last top-level combinator) */
function lastCompoundStart(sel: string): number {
  let depth = 0
  let start = 0
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i]
    if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (depth === 0 && (c === ' ' || c === '>' || c === '+' || c === '~')) start = i + 1
  }
  return start
}

/** add the attribute to the last compound selector, after its last non-pseudo part */
function scopeCompound(sel: string, attr: string): string {
  const start = lastCompoundStart(sel)
  const compound = sel.slice(start)
  // position after the last non-pseudo simple selector
  let insert = 0
  for (let i = 0; i < compound.length; i++) {
    const c = compound[i]
    if (c === '[') {
      const e = compound.indexOf(']', i)
      i = e < 0 ? compound.length : e
      insert = i + 1
      continue
    }
    if (c === ':') {
      // skip the pseudo and its arguments
      i++
      if (compound[i] === ':') i++
      while (i < compound.length && /[\w-]/.test(compound[i])) i++
      if (compound[i] === '(') {
        let d = 0
        for (; i < compound.length; i++) {
          if (compound[i] === '(') d++
          else if (compound[i] === ')' && --d === 0) break
        }
      } else i--
      continue
    }
    insert = i + 1
  }
  return sel.slice(0, start) + compound.slice(0, insert) + attr + compound.slice(insert)
}
