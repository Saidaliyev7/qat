// An Angular template, read (Phase 10 B2): HTML with Angular's syntax — `{{ interpolation }}`,
// `[prop]`, `(event)`, `[(two-way)]`, `[class.x]`, `[style.x]`, `[attr.x]`, `#ref`, `*ngIf` /
// `*ngFor` / `*ngSwitchCase`, and the built-in control flow `@if`, `@for`, `@switch`, `@defer`,
// `@let` — into a tree the converter turns into `.qx` JSX. A hand-written reader: an app being
// migrated is read, never installed, so Angular's own compiler is not at hand.

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])

/**
 * @typedef {{ name: string, value: string | null, kind: 'static' | 'prop' | 'event' | 'two-way' | 'structural' | 'ref' | 'let', key: string }} Attr
 * @typedef {{ type: 'el', name: string, attrs: Attr[], children: TNode[], line: number }
 *   | { type: 'text', parts: (string | { expr: string })[], line: number }
 *   | { type: 'comment', text: string }
 *   | { type: 'if', branches: { cond: string | null, alias: string | null, children: TNode[] }[], line: number }
 *   | { type: 'for', item: string, of: string, track: string | null, locals: Record<string, string>, children: TNode[], empty: TNode[] | null, line: number }
 *   | { type: 'switch', expr: string, cases: { value: string | null, children: TNode[] }[], line: number }
 *   | { type: 'defer', children: TNode[], placeholder: TNode[] | null, line: number }
 *   | { type: 'let', name: string, expr: string, line: number }} TNode
 */

/** the attribute's kind and key: `[x]` prop x, `(x)` event x, `[(x)]` two-way x, `*x` structural, `#x` ref */
function attrKind(/** @type {string} */ name) {
  if (name.startsWith('[(') && name.endsWith(')]')) return { kind: 'two-way', key: name.slice(2, -2) }
  if (name.startsWith('[') && name.endsWith(']')) return { kind: 'prop', key: name.slice(1, -1) }
  if (name.startsWith('(') && name.endsWith(')')) return { kind: 'event', key: name.slice(1, -1) }
  if (name.startsWith('bind-')) return { kind: 'prop', key: name.slice(5) }
  if (name.startsWith('on-')) return { kind: 'event', key: name.slice(3) }
  if (name.startsWith('bindon-')) return { kind: 'two-way', key: name.slice(7) }
  if (name.startsWith('*')) return { kind: 'structural', key: name.slice(1) }
  if (name.startsWith('#')) return { kind: 'ref', key: name.slice(1) }
  if (name.startsWith('ref-')) return { kind: 'ref', key: name.slice(4) }
  if (name.startsWith('let-')) return { kind: 'let', key: name.slice(4) }
  return { kind: 'static', key: name }
}

/** `{{ a }} text {{ b | pipe }}` → parts */
function interpolate(/** @type {string} */ text) {
  /** @type {(string | { expr: string })[]} */ const parts = []
  let i = 0
  for (;;) {
    const a = text.indexOf('{{', i)
    if (a < 0) break
    const b = text.indexOf('}}', a + 2)
    if (b < 0) break
    if (a > i) parts.push(text.slice(i, a))
    parts.push({ expr: text.slice(a + 2, b).trim() })
    i = b + 2
  }
  if (i < text.length) parts.push(text.slice(i))
  return parts
}

/** the text up to the parenthesis that closes the one at `at` (strings and nesting respected) */
function balanced(/** @type {string} */ s, /** @type {number} */ at, open = '(', close = ')') {
  let depth = 0
  let q = ''
  for (let i = at; i < s.length; i++) {
    const c = s[i]
    if (q) {
      if (c === '\\') i++
      else if (c === q) q = ''
      continue
    }
    if (c === '"' || c === "'" || c === '`') q = c
    else if (c === open) depth++
    else if (c === close && --depth === 0) return i
  }
  return -1
}

/**
 * Read a template.
 * @param {string} src
 * @returns {{ nodes: TNode[], errors: string[] }}
 */
export function parseTemplate(src) {
  let i = 0
  /** @type {string[]} */ const errors = []
  const line = () => src.slice(0, i).split('\n').length
  /** @type {{ name: string, children: TNode[], node: any }[]} */ const stack = [{ name: '#root', children: [], node: null }]
  const top = () => stack[stack.length - 1]
  /** the children list a block opened with `{` writes to, closed by its `}` */
  const push = (/** @type {TNode} */ n) => top().children.push(n)
  let text = ''
  const flush = () => {
    if (text) {
      const parts = interpolate(text)
      if (parts.some((p) => typeof p !== 'string' || p.trim())) push({ type: 'text', parts, line: line() })
      text = ''
    }
  }
  /** open a block body: what follows until the matching `}` is its children */
  const openBlock = (/** @type {string} */ name, /** @type {any} */ node, /** @type {TNode[]} */ into) => stack.push({ name: '@' + name, children: into, node })
  while (i < src.length) {
    const c = src[i]
    // a comment
    if (src.startsWith('<!--', i)) {
      flush()
      const e = src.indexOf('-->', i)
      i = e < 0 ? src.length : e + 3
      continue
    }
    // an interpolation, whole: its braces are not a block's
    if (src.startsWith('{{', i)) {
      const e = src.indexOf('}}', i + 2)
      const end = e < 0 ? src.length : e + 2
      text += src.slice(i, end)
      i = end
      continue
    }
    // a closing block brace
    if (c === '}' && top().name.startsWith('@')) {
      flush()
      const b = stack.pop()
      i++
      // what may follow a block's body: @else, @else if, @empty, @placeholder/@loading/@error
      const rest = src.slice(i)
      const m = /^\s*@(else if|else|empty|placeholder|loading|error)\b\s*/.exec(rest)
      if (m && b) {
        i += m[0].length
        const kind = m[1]
        if ((kind === 'else if' || kind === 'else') && b.node.type === 'if') {
          let cond = null
          let alias = null
          if (kind === 'else if') {
            const e = balanced(src, src.indexOf('(', i))
            const inner = src.slice(src.indexOf('(', i) + 1, e)
            ;[cond, alias] = splitAs(inner)
            i = e + 1
          }
          i = src.indexOf('{', i) + 1
          const br = { cond, alias, children: /** @type {TNode[]} */ ([]) }
          b.node.branches.push(br)
          openBlock('if', b.node, br.children)
        } else if (kind === 'empty' && b.node.type === 'for') {
          i = src.indexOf('{', i) + 1
          b.node.empty = []
          openBlock('for', b.node, b.node.empty)
        } else if (b.node.type === 'defer') {
          // (a parameter list may follow: `@placeholder (minimum 500ms)`)
          if (src[i] === '(') i = balanced(src, i) + 1
          i = src.indexOf('{', i) + 1
          const list = /** @type {TNode[]} */ ([])
          if (kind === 'placeholder' || kind === 'loading') b.node.placeholder = b.node.placeholder ?? list
          openBlock('defer', b.node, list)
        }
      }
      continue
    }
    // a block: @if (…) {, @for (…) {, @switch (…) {, @case (…) {, @default {, @defer {, @let x = …;
    if (c === '@' && /^@(if|for|switch|case|default|defer|let)\b/.test(src.slice(i))) {
      flush()
      const kw = /** @type {RegExpExecArray} */ (/^@(\w+)/.exec(src.slice(i)))[1]
      i += kw.length + 1
      const at = line()
      if (kw === 'let') {
        const e = src.indexOf(';', i)
        const m = /^\s*([\w$]+)\s*=\s*([\s\S]*)$/.exec(src.slice(i, e))
        if (m) push({ type: 'let', name: m[1], expr: m[2].trim(), line: at })
        i = e + 1
        continue
      }
      let params = ''
      const p = src.indexOf('(', i)
      const brace = src.indexOf('{', i)
      if (p >= 0 && p < brace) {
        const e = balanced(src, p)
        params = src.slice(p + 1, e)
        i = e + 1
      }
      i = src.indexOf('{', i) + 1
      if (kw === 'if') {
        const [cond, alias] = splitAs(params)
        const node = /** @type {any} */ ({ type: 'if', branches: [{ cond, alias, children: [] }], line: at })
        push(node)
        openBlock('if', node, node.branches[0].children)
      } else if (kw === 'for') {
        const node = /** @type {any} */ ({ ...forParams(params), children: [], empty: null, line: at })
        push(node)
        openBlock('for', node, node.children)
      } else if (kw === 'switch') {
        const node = /** @type {any} */ ({ type: 'switch', expr: params.trim(), cases: [], line: at })
        push(node)
        openBlock('switch', node, [])
      } else if (kw === 'case' || kw === 'default') {
        const sw = [...stack].reverse().find((s) => s.node?.type === 'switch')?.node
        const cs = { value: kw === 'case' ? params.trim() : null, children: /** @type {TNode[]} */ ([]) }
        sw?.cases.push(cs)
        openBlock('case', sw, cs.children)
      } else if (kw === 'defer') {
        const node = /** @type {any} */ ({ type: 'defer', children: [], placeholder: null, line: at })
        push(node)
        openBlock('defer', node, node.children)
      }
      continue
    }
    // a tag
    if (c === '<' && /[a-zA-Z/]/.test(src[i + 1] ?? '')) {
      flush()
      if (src[i + 1] === '/') {
        const e = src.indexOf('>', i)
        const name = src.slice(i + 2, e).trim().toLowerCase()
        i = e + 1
        // close up to the matching element (a stray close is reported, not fatal)
        const k = stack.map((s) => s.name).lastIndexOf(name)
        if (k > 0) stack.length = k
        else errors.push(`line ${line()}: </${name}> closes nothing`)
        continue
      }
      const at = line()
      const m = /^<([a-zA-Z][\w:-]*)/.exec(src.slice(i))
      const raw = m ? m[1] : 'div'
      i += raw.length + 1
      /** @type {Attr[]} */ const attrs = []
      for (;;) {
        while (/\s/.test(src[i] ?? '')) i++
        if (src[i] === '>' || src.startsWith('/>', i) || i >= src.length) break
        const am = /^([^\s=>/]+|\/(?!>))/.exec(src.slice(i))
        if (!am) {
          i++
          continue
        }
        const name = am[1]
        i += name.length
        while (/\s/.test(src[i] ?? '')) i++
        let value = null
        if (src[i] === '=') {
          i++
          while (/\s/.test(src[i] ?? '')) i++
          const q = src[i]
          if (q === '"' || q === "'") {
            const e = src.indexOf(q, i + 1)
            value = src.slice(i + 1, e)
            i = e + 1
          } else {
            const vm = /^[^\s>]+/.exec(src.slice(i))
            value = vm ? vm[0] : ''
            i += value.length
          }
        }
        attrs.push(/** @type {Attr} */ ({ name, value, ...attrKind(name) }))
      }
      const selfClose = src.startsWith('/>', i)
      i += selfClose ? 2 : 1
      // (Angular keeps an element name's case for components; HTML elements are lowercase)
      const name = /[A-Z]/.test(raw) && !raw.includes('-') ? raw : raw.toLowerCase()
      const el = /** @type {any} */ ({ type: 'el', name, attrs, children: [], line: at })
      push(el)
      if (!selfClose && !VOID.has(name)) {
        // raw text elements: their content is text, not markup
        if (name === 'script' || name === 'style' || name === 'textarea') {
          const e = src.toLowerCase().indexOf(`</${name}`, i)
          const body = src.slice(i, e < 0 ? src.length : e)
          if (body) el.children.push({ type: 'text', parts: interpolate(body), line: at })
          i = e < 0 ? src.length : src.indexOf('>', e) + 1
        } else stack.push({ name, children: el.children, node: el })
      }
      continue
    }
    text += c
    i++
  }
  flush()
  if (stack.length > 1) errors.push(...stack.slice(1).map((s) => `${s.name.startsWith('@') ? 'a block ' + s.name : '<' + s.name + '>'} is not closed`))
  return { nodes: stack[0].children, errors }
}

/** `cond; as alias` → [cond, alias] */
function splitAs(/** @type {string} */ s) {
  const m = /^([\s\S]*?);\s*as\s+([\w$]+)\s*$/.exec(s.trim())
  return m ? [m[1].trim(), m[2]] : [s.trim(), null]
}

/** `item of items; track item.id; let i = $index, last = $last` */
function forParams(/** @type {string} */ s) {
  const parts = s.split(';').map((x) => x.trim()).filter(Boolean)
  const m = /^([\w$]+)\s+of\s+([\s\S]+)$/.exec(parts[0] ?? '')
  /** @type {Record<string, string>} */ const locals = {}
  let track = null
  for (const p of parts.slice(1)) {
    if (p.startsWith('track ')) track = p.slice(6).trim()
    else if (p.startsWith('let '))
      for (const d of p.slice(4).split(',')) {
        const dm = /^\s*([\w$]+)\s*=\s*(\$\w+)\s*$/.exec(d)
        if (dm) locals[dm[1]] = dm[2]
      }
  }
  return { type: /** @type {'for'} */ ('for'), item: m?.[1] ?? 'item', of: m?.[2]?.trim() ?? '[]', track, locals }
}

/**
 * `*ngFor="let x of xs; trackBy: f; let i = index"` → the same shape as @for's
 * @param {string} v
 */
export function ngForParams(v) {
  const m = /let\s+([\w$]+)\s+of\s+([^;]+)/.exec(v)
  /** @type {Record<string, string>} */ const locals = {}
  for (const lm of v.matchAll(/let\s+([\w$]+)\s*=\s*(index|first|last|even|odd|count)\b/g)) locals[lm[1]] = '$' + lm[2]
  for (const lm of v.matchAll(/\b(index|first|last|even|odd|count)\s+as\s+([\w$]+)/g)) locals[lm[2]] = '$' + lm[1]
  const tb = /trackBy\s*:\s*([\w$.]+)/.exec(v)
  return { item: m?.[1] ?? 'item', of: m?.[2]?.trim() ?? '[]', track: tb ? `${tb[1]}($index, ${m?.[1] ?? 'item'})` : null, locals }
}
