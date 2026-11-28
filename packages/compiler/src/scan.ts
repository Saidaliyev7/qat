/**
 * Structure scanner for `.qx` (SPEC §5, §7, §4 modifiers).
 *
 * A small JS/JSX-aware lexer: it tracks strings, template literals, comments, regex literals, JSX
 * tags, attributes and text, which is enough to find the `.qx` extensions that are not TSX:
 *   - block tags in JSX children (`{if (x)}` … `{/if}`),
 *   - event modifiers in attribute names (`on:click|prevent`, `on:input|debounce:300`), a gesture's
 *     second colon (`on:swipe:left`, scanned as `on:swipe-left`) and forwarding (`on:*`, as `on:_`),
 *   - events as signals in JS (`on:scroll(window, map)`, scanned as the call `$o$scroll(window, map)`),
 *   - top-level `<style>` elements.
 * Each extension is replaced by a placeholder of exactly the same length (newlines kept), so the
 * result is valid TSX whose offsets are identical to the original source.
 */
import type { Diagnostic } from './diagnostics'
import { diag } from './diagnostics'

export type BlockKind =
  | 'if'
  | 'elseif'
  | 'else'
  | '/if'
  | 'for'
  | '/for'
  | 'switch'
  | 'case'
  | 'default'
  | '/switch'
  | 'try'
  | 'catch'
  | '/try'

export interface BlockTag {
  kind: BlockKind
  /** offsets of the whole `{…}` tag */
  start: number
  end: number
  /** offsets of the head: the parenthesized part for if/elseif/for/switch/catch, the expression for case */
  headStart: number
  headEnd: number
}

export interface StyleBlock {
  start: number
  end: number
  contentStart: number
  contentEnd: number
  attrs: Record<string, string>
}

export interface Modifier {
  /** start of the attribute name */
  nameStart: number
  /** e.g. 'on:click' */
  name: string
  mods: string[]
  modsStart: number
}

/** `on:scroll|throttle:100(window, map)` in JS: an event as a signal (additions §6.4) */
export interface EventSignal {
  /** start of `on` */
  start: number
  /** the event, e.g. 'scroll' */
  event: string
  mods: string[]
  /** end of the name and modifiers (the `(` follows) */
  end: number
}

export interface ScanResult {
  code: string
  blocks: Map<number, BlockTag>
  styles: StyleBlock[]
  modifiers: Map<number, Modifier>
  diagnostics: Diagnostic[]
  /** synthetic fragments around blocks that are a component's result (`return ({if (x)}…{/if})`) */
  rootBlocks: Set<number>
  /** an expression that stands among a component's roots (`<h1/> {children}`), by the offset of its `(` — written over its `{` */
  rootExprs?: Set<number>
  // the braces of a comment in braces among the roots: not in the output either
  gone?: number[]
  /** events as signals, by the offset of `on` */
  eventSignals?: Map<number, EventSignal>
  /** attribute names written with a second colon (`on:swipe:left`) or as `on:*`, by name start */
  eventNames?: Map<number, string>
}

const ROOT_BLOCK = /^\{\s*(?:(?:if|for|switch)\s*\(|try\s*\})/
const OPEN: Record<string, BlockKind> = { if: 'if', for: 'for', switch: 'switch', try: 'try' }
const CLOSE_OF: Record<string, BlockKind> = { if: '/if', for: '/for', switch: '/switch', try: '/try' }
const KIND_OF_CLOSE: Record<string, string> = { '/if': 'if', '/for': 'for', '/switch': 'switch', '/try': 'try' }
const isIdStart = (c: string) => /[A-Za-z_$ -￿]/.test(c)
const isId = (c: string) => /[\w$ -￿-]/.test(c)
const isWord = (c: string) => /[\w$ -￿]/.test(c)

// After these tokens a `/` starts a regex and a `<` may start JSX.
const EXPR_KEYWORDS = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await', 'export', 'default', 'extends',
])

export function scan(src: string, file = 'input.qx'): ScanResult {
  const out = src.split('')
  const blocks = new Map<number, BlockTag>()
  const styles: StyleBlock[] = []
  const modifiers = new Map<number, Modifier>()
  const eventSignals = new Map<number, EventSignal>()
  const eventNames = new Map<number, string>()
  const diagnostics: Diagnostic[] = []
  const rootBlocks = new Set<number>()
  const rootExprs = new Set<number>()
  const gone: number[] = []
  let i = 0
  const n = src.length
  /** last significant JS token: '' (start), an operator/punctuator char, 'word:<w>', 'value' */
  let prev = ''

  const blank = (a: number, b: number) => {
    for (let k = a; k < b; k++) if (src[k] !== '\n' && src[k] !== '\r') out[k] = ' '
  }
  const error = (code: string, at: number, end: number, args: Record<string, string> = {}) =>
    diagnostics.push(diag(code, src, file, at, end, args))

  const exprAllowed = () =>
    prev === '' ||
    (prev.length === 1 && '([{,;=:?!&|^~+-*%<>/'.includes(prev)) ||
    prev === '=>' ||
    (prev.startsWith('word:') && EXPR_KEYWORDS.has(prev.slice(5)))

  // ------------------------------------------------------------------ JS mode
  /** Scan JS until the matching closer (`)`, `}` or `]`) at depth 0, or EOF. Returns the closer's index. */
  function js(until: string | null, topLevel = false): number {
    const stack: string[] = []
    while (i < n) {
      const c = src[i]
      if (c === '\n' || c === ' ' || c === '\t' || c === '\r') {
        i++
        continue
      }
      if (c === '/' && src[i + 1] === '/') {
        while (i < n && src[i] !== '\n') i++
        continue
      }
      if (c === '/' && src[i + 1] === '*') {
        const e = src.indexOf('*/', i + 2)
        i = e < 0 ? n : e + 2
        continue
      }
      if (c === '"' || c === "'") {
        string(c)
        prev = 'value'
        continue
      }
      if (c === '`') {
        template()
        prev = 'value'
        continue
      }
      if (c === '/' && exprAllowed()) {
        regex()
        prev = 'value'
        continue
      }
      if (c === '<' && topLevel && stack.length === 0 && src.startsWith('<style', i) && /[\s>]/.test(src[i + 6] || '')) {
        style()
        prev = ';'
        continue
      }
      if (c === '<' && exprAllowed() && (isIdStart(src[i + 1] || '') || src[i + 1] === '>')) {
        if (!isGeneric()) {
          jsxElement()
          adjacentRoots()
          prev = 'value'
          continue
        }
      }
      // an expression as the first of the roots: `return ( {children} <footer/> )` — what a React
      // fragment that begins with one becomes (D351)
      if (c === '{' && prev === '(' && !isRootBlock(i) && isFirstRootExpr(i)) {
        rootExpr()
        adjacentRoots()
        prev = 'value'
        continue
      }
      // a block as the result: `return ({if (x)}…{/if})`, `() => {for (…)}…{/for}`
      if (c === '{' && (prev === '(' || prev === '=>' || prev === ',' || prev === 'word:return') && isRootBlock(i)) {
        rootBlock()
        adjacentRoots()
        prev = 'value'
        continue
      }
      if (c === '(' || c === '[' || c === '{') {
        stack.push(c === '(' ? ')' : c === '[' ? ']' : '}')
        prev = c
        i++
        continue
      }
      if (c === ')' || c === ']' || c === '}') {
        if (stack.length === 0) {
          if (until === c) return i
          i++
          prev = c === ')' || c === ']' ? 'value' : '}'
          continue
        }
        stack.pop()
        i++
        prev = c === ')' || c === ']' ? 'value' : '}'
        continue
      }
      if (isWord(c)) {
        const s = i
        const before = exprAllowed()
        while (i < n && isWord(src[i])) i++
        const w = src.slice(s, i)
        // `static(() => …)` (10b B2): a strict-mode reserved word, so the parser could not read the call —
        // written `_qstat` (the same length), which the compiler knows as the macro
        if (w === 'static' && before && prev !== '.' && /^\s*\(/.test(src.slice(i, i + 40))) {
          for (let k = 0; k < 6; k++) out[s + k] = '_qstat'[k]
          prev = 'value'
          continue
        }
        // an event as a signal: `on:<event>[|modifiers](` where an expression may start
        // (`{ on: x }` — with a space — stays an object key)
        if (w === 'on' && before && src[i] === ':' && /[a-z]/.test(src[i + 1] || '')) {
          let k = i + 1
          while (k < n && /\w/.test(src[k])) k++
          const event = src.slice(i + 1, k)
          let mods: string[] = []
          const modsAt = k
          if (src[k] === '|') {
            while (k < n && (src[k] === '|' || src[k] === ':' || src[k] === '+' || isId(src[k]))) k++
            mods = src.slice(modsAt + 1, k).split('|')
          }
          if (src[k] === '(') {
            out[s] = '$'
            out[s + 1] = 'o'
            out[s + 2] = '$'
            blank(modsAt, k)
            eventSignals.set(s, { start: s, event, mods, end: k })
            i = k
            prev = 'value'
            continue
          }
        }
        prev = /^\d/.test(w) || !isNaN(Number(w)) ? 'value' : EXPR_KEYWORDS.has(w) ? 'word:' + w : 'value'
        continue
      }
      if (c === '=' && src[i + 1] === '>') {
        prev = '=>'
        i += 2
        continue
      }
      if (c === '.' && src[i + 1] === '.' && src[i + 2] === '.') {
        prev = '.'
        i += 3
        continue
      }
      prev = c
      i++
    }
    return n
  }

  /**
   * Multiple root elements (`return <h1/> <p/>`): turn the whitespace between adjacent roots into
   * `,` so the expression parses as a sequence, which codegen treats as several roots.
   */
  function adjacentRoots() {
    for (;;) {
      let k = i
      // (between two roots: whitespace, a comment, and a comment in braces — `{/* … */}`, which is
      // nothing among an element's children and nothing here: its braces go, D350)
      for (;;) {
        while (k < n && /\s/.test(src[k])) k++
        const braces = src[k] === '{' ? /^\{\s*(?=\/\*)/.exec(src.slice(k, k + 80)) : null
        const open = braces ? k + braces[0].length : k
        if (src[open] !== '/' || src[open + 1] !== '*') break
        const end = src.indexOf('*/', open + 2)
        if (end < 0) return
        if (!braces) {
          k = end + 2
          continue
        }
        let close = end + 2
        while (close < n && /\s/.test(src[close])) close++
        if (src[close] !== '}') break
        out[k] = ' '
        out[close] = ' '
        gone.push(k, close)
        k = close + 1
      }
      const block = src[k] === '{' && isRootBlock(k)
      const expr = !block && k > i && src[k] === '{' && isRootExpr(k)
      if (!block && !expr && (src[k] !== '<' || !(isIdStart(src[k + 1] || '') || src[k + 1] === '>'))) return
      if (k === i) {
        error('QX-ADJACENT-ROOTS', k, k + 1)
        return
      }
      out[i] = src[i] === '\n' ? '\n' : ','
      if (out[i] === '\n') {
        // keep the newline: put the comma on the first other whitespace character
        let w = i
        while (w < k && (src[w] === '\n' || src[w] === '\r')) w++
        // only line breaks (or a comment right after them): the first one becomes the comma (offsets stay the same)
        out[w < k && /\s/.test(src[w]) ? w : i] = ','
      }
      i = k
      if (block) rootBlock()
      else if (expr) rootExpr()
      else jsxElement()
    }
  }

  /**
   * `{expr}` at k, after a root: a root too (`<h1>…</h1> {children}`), when another root or the
   * closing parenthesis follows it — after an element nothing else begins with a brace but a block
   * statement on the next line, which neither follows
   */
  function isRootExpr(k: number): boolean {
    const j = afterBraces(k)
    if (j < 0) return false
    return src[j] === ')' || src[j] === '{' || (src[j] === '<' && (isIdStart(src[j + 1] || '') || src[j + 1] === '>')) || (src[j] === '/' && src[j + 1] === '*')
  }

  /** the first character that is not whitespace after the `}` that closes the `{` at k (-1: none) */
  function afterBraces(k: number): number {
    let depth = 0
    let j = k
    for (; j < n; j++) {
      const c = src[j]
      if (c === '"' || c === "'" || c === '`') {
        const q = c
        for (j++; j < n && src[j] !== q; j++) if (src[j] === '\\') j++
      } else if (c === '{') depth++
      else if (c === '}' && !--depth) break
    }
    if (j >= n) return -1
    for (j++; j < n && /\s/.test(src[j]); j++);
    return j
  }

  /**
   * `{expr}` at k, the first thing in a result's parentheses — `return ( {children} <footer/> )`,
   * `=> ( {title} <main/> )` — with a root after it: an element as it opens (`<name` then a space,
   * `>` or `/`), or a block. Anywhere else, and before anything else, the braces are an object's:
   * `({ a })` is one, and `({ a } < b)` compares it. (D350 left this unwritten: a React fragment
   * that begins with an expression — a layout's `<>{children}<Footer /></>` — had nothing to
   * become, and migrate wrote what did not parse.)
   */
  function isFirstRootExpr(k: number): boolean {
    let b = k - 1
    while (b >= 0 && /\s/.test(src[b])) b--
    if (src[b] !== '(') return false
    // (`return ((` … `))`: parentheses in parentheses are the result's still)
    for (b--; b >= 0 && /[\s(]/.test(src[b]); b--);
    const result = (src[b] === '>' && src[b - 1] === '=') || (src.slice(Math.max(0, b - 5), b + 1) === 'return' && !/[\w$]/.test(src[b - 6] || ''))
    if (!result) return false
    const j = afterBraces(k)
    if (j < 0) return false
    if (src[j] === '{') return isRootBlock(j)
    if (src[j] !== '<') return false
    if (!/[A-Za-z_$]/.test(src[j + 1] || '')) return false
    let e = j + 1
    while (e < n && /[\w$.:-]/.test(src[e])) e++
    return /[\s>/]/.test(src[e] || '')
  }

  /** the expression in parentheses, written over its braces: one more of the sequence the roots are */
  function rootExpr() {
    const s = i
    i++
    const saved = prev
    prev = '('
    js('}')
    prev = saved
    if (src[i] !== '}') return
    out[s] = '('
    out[i] = ')'
    i++
    rootExprs.add(s)
  }

  /** `{if (…)}`, `{for (…)}`, `{switch (…)}`, `{try}` at k — not a function body (`{ if (x) return }`) */
  function isRootBlock(k: number): boolean {
    const m = ROOT_BLOCK.exec(src.slice(k, k + 12))
    if (!m) return false
    if (/try\s*\}$/.test(m[0])) return true
    // the head's closing parenthesis must be followed by the tag's `}`
    let j = k + m[0].length
    let depth = 1
    for (; j < n && depth; j++) {
      const c = src[j]
      if (c === '"' || c === "'" || c === '`') {
        const q = c
        for (j++; j < n && src[j] !== q; j++) if (src[j] === '\\') j++
      } else if (c === '(') depth++
      else if (c === ')') depth--
    }
    while (j < n && /\s/.test(src[j])) j++
    return src[j] === '}'
  }

  /**
   * A block outside JSX children: scanned as the children of a synthetic fragment, written over
   * the block's own tags so offsets stay the same — `{if (x)}` → `<>{0   }`, `{/if}` → `{}</>`
   * (closing placeholders may be empty containers). Codegen renders the fragment's content.
   */
  function rootBlock() {
    const s = i
    const first = blocks.size
    children('', s, true)
    const tags = [...blocks.values()].slice(first)
    const open = tags[0]
    const close = tags.findLast((t) => t.kind.startsWith('/'))
    if (!open || open.start !== s || !close || open.end - open.start < 5) return
    out[s] = '<'
    out[s + 1] = '>'
    out[s + 2] = '{'
    out[s + 3] = '0'
    for (let k = s + 4; k < open.end - 1; k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' '
    blocks.delete(s)
    blocks.set(s + 2, { ...open, start: s + 2 })
    const at = close.start
    for (let k = at; k < close.end; k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' '
    out[at] = '{'
    out[close.end - 4] = '}'
    out[close.end - 3] = '<'
    out[close.end - 2] = '/'
    out[close.end - 1] = '>'
    rootBlocks.add(s)
  }

  function string(q: string) {
    i++
    while (i < n && src[i] !== q && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1
    i++
  }

  function template() {
    i++
    while (i < n && src[i] !== '`') {
      if (src[i] === '\\') i += 2
      else if (src[i] === '$' && src[i + 1] === '{') {
        i += 2
        const saved = prev
        prev = '('
        js('}')
        prev = saved
        i++
      } else i++
    }
    i++
  }

  function regex() {
    i++
    let cls = false
    while (i < n && src[i] !== '\n') {
      const c = src[i]
      if (c === '\\') i += 2
      else {
        if (c === '[') cls = true
        else if (c === ']') cls = false
        else if (c === '/' && !cls) break
        i++
      }
    }
    i++
    while (i < n && /[a-z]/.test(src[i])) i++
  }

  /** TSX: `<T,>` or `<T extends U>` is a type parameter list, not JSX */
  function isGeneric(): boolean {
    let k = i + 1
    while (k < n && isWord(src[k])) k++
    while (src[k] === ' ') k++
    return src[k] === ',' || src.startsWith('extends ', k)
  }

  // ------------------------------------------------------------------ JSX
  function tagName(): string {
    const s = i
    while (i < n && (isId(src[i]) || src[i] === '.' || src[i] === ':')) i++
    return src.slice(s, i)
  }

  function skipWs() {
    while (i < n && /\s/.test(src[i])) i++
  }

  /** at `<`: an element (or a fragment, which the parser reports) with its children */
  function jsxElement() {
    const start = i
    i++ // <
    const name = tagName()
    attributes()
    if (src[i] === '/' && src[i + 1] === '>') {
      i += 2
      return
    }
    if (src[i] !== '>') return // malformed: let the parser report it
    i++
    children(name, start)
  }

  function attributes() {
    for (;;) {
      skipWs()
      const c = src[i]
      if (i >= n || c === '>' || (c === '/' && src[i + 1] === '>')) return
      if (c === '{') {
        // spread `{...x}` — or a block in attribute position
        const s = i
        i++
        skipWs()
        if (blockKeyword()) error('QX-BLOCK-ATTR', s, s + 1)
        i = s + 1
        const saved = prev
        prev = '('
        js('}')
        prev = saved
        i++
        continue
      }
      const nameStart = i
      while (i < n && (isId(src[i]) || src[i] === ':')) i++
      let name = src.slice(nameStart, i)
      // forwarding: `on:*={props}` (TSX has no `*` in a name: `on:_`)
      if (name === 'on:' && src[i] === '*') {
        out[i] = '_'
        i++
        name = 'on:*'
        eventNames.set(nameStart, name)
      }
      if (!name) {
        i++
        continue
      }
      // (D356) `style:--x={…}`: a JSX name cannot begin with a hyphen, and the parser's word for it
      // was "Unexpected token". Said here, with the way a custom property is written; the parser
      // reads the name with its hyphens as underscores
      if (name.startsWith('style:--')) {
        error('QX-STYLE-CUSTOM', nameStart, i, { name, prop: name.slice(6) })
        out[nameStart + 6] = out[nameStart + 7] = '_'
      }
      // a gesture's direction: `on:swipe:left` (TSX allows one colon: `on:swipe-left`)
      const second = name.startsWith('on:') ? name.indexOf(':', 3) : -1
      if (second > 0) {
        out[nameStart + second] = '-'
        eventNames.set(nameStart, name)
      }
      if (src[i] === '|') {
        const modsStart = i
        // (a parameter follows a colon: `|debounce:300`, `|key:Ctrl+K`)
        while (i < n && (src[i] === '|' || src[i] === ':' || src[i] === '+' || src[i] === '.' || isId(src[i]))) i++
        const mods = src.slice(modsStart + 1, i).split('|')
        modifiers.set(nameStart, { nameStart, name, mods, modsStart })
        blank(modsStart, i)
      }
      skipWs()
      if (src[i] !== '=') continue
      i++
      skipWs()
      if (src[i] === '"' || src[i] === "'") {
        const q = src[i++]
        while (i < n && src[i] !== q) i++
        i++
      } else if (src[i] === '{') {
        const s = i
        i++
        skipWs()
        if (blockKeyword()) error('QX-BLOCK-ATTR', s, s + 1)
        i = s + 1
        const saved = prev
        prev = '('
        js('}')
        prev = saved
        i++
      } else if (src[i] === '<') jsxElement()
    }
  }

  /** the keyword of a block tag at `i` (just after `{` and whitespace), or '' */
  function blockKeyword(): string {
    const m = /^(\/(if|for|switch|try)|else\s+if|if|else|for|switch|case|default|try|catch)(?![\w$])/.exec(src.slice(i, i + 12))
    return m ? m[1] : ''
  }

  function children(parent: string, parentStart: number, root = false) {
    interface Open {
      kind: string
      tag: BlockTag
      sawElse?: boolean
    }
    const stack: Open[] = []
    while (i < n) {
      const c = src[i]
      if (c === '<') {
        if (src[i + 1] === '/') {
          // closing tag
          const s = i
          i += 2
          tagName()
          skipWs()
          if (src[i] === '>') i++
          for (const o of stack) error('QX-BLOCK-UNCLOSED', o.tag.start, o.tag.end, { kind: o.kind, close: '{/' + o.kind + '}' })
          void s
          void parent
          void parentStart
          return
        }
        jsxElement()
        continue
      }
      if (c === '{') {
        const s = i
        i++
        skipWs()
        const kw = blockKeyword()
        if (!kw) {
          i = s + 1
          const saved = prev
          prev = '('
          js('}')
          prev = saved
          i++
          continue
        }
        const tag = blockTag(s, kw.replace(/\s+/, ' '))
        if (!tag) continue
        blank(tag.start + 1, tag.end - 1)
        out[tag.start + 1] = '0'
        blocks.set(tag.start, tag)
        const k = tag.kind
        if (k === 'if' || k === 'for' || k === 'switch' || k === 'try') stack.push({ kind: k, tag })
        else if (k === 'elseif' || k === 'else') {
          const top = stack[stack.length - 1]
          if (!top || top.kind !== 'if') error('QX-BLOCK-STRAY', tag.start, tag.end, { tag: k === 'else' ? '{else}' : '{else if}', block: '{if}' })
          else if (top.sawElse) error('QX-BLOCK-STRAY', tag.start, tag.end, { tag: k === 'else' ? '{else}' : '{else if}', block: 'after {else}' })
          else if (k === 'else') top.sawElse = true
        } else if (k === 'case' || k === 'default') {
          const top = stack[stack.length - 1]
          if (!top || top.kind !== 'switch') error('QX-BLOCK-STRAY', tag.start, tag.end, { tag: '{' + k + '}', block: '{switch}' })
        } else if (k === 'catch') {
          const top = stack[stack.length - 1]
          if (!top || top.kind !== 'try') error('QX-BLOCK-STRAY', tag.start, tag.end, { tag: '{catch}', block: '{try}' })
          else if (top.sawElse) error('QX-BLOCK-STRAY', tag.start, tag.end, { tag: '{catch}', block: 'after {catch}' })
          else top.sawElse = true
        } else {
          const want = KIND_OF_CLOSE[k]
          const top = stack[stack.length - 1]
          if (!top) error('QX-BLOCK-STRAY', tag.start, tag.end, { tag: '{' + k + '}', block: '{' + want + '}' })
          else if (top.kind !== want) {
            error('QX-BLOCK-MISMATCH', tag.start, tag.end, {
              close: '{' + k + '}',
              open: '{' + top.kind + '}',
              line: String(lineOf(src, top.tag.start)),
              col: String(colOf(src, top.tag.start)),
              expected: CLOSE_OF[top.kind] ? '{' + CLOSE_OF[top.kind] + '}' : '',
            })
            // recover: close up to a matching opener if there is one
            const idx = stack.map((o) => o.kind).lastIndexOf(want)
            if (idx >= 0) {
              for (const o of stack.slice(idx + 1)) error('QX-BLOCK-UNCLOSED', o.tag.start, o.tag.end, { kind: o.kind, close: '{/' + o.kind + '}' })
              stack.length = idx
            }
          } else stack.pop()
        }
        // a root block ends with its own closing tag
        if (root && !stack.length) return
        continue
      }
      if (root && !stack.length) return
      i++ // JSX text
    }
    for (const o of stack) error('QX-BLOCK-UNCLOSED', o.tag.start, o.tag.end, { kind: o.kind, close: '{/' + o.kind + '}' })
  }

  /** parse a block tag starting at `{` (s); `i` is at the keyword */
  function blockTag(s: number, kw: string): BlockTag | null {
    const kind: BlockKind = kw === 'else if' ? 'elseif' : kw in OPEN ? OPEN[kw] : (kw as BlockKind)
    // advance past the keyword (it may contain any whitespace for `else if`)
    const m = /^(\/\w+|else\s+if|\w+)/.exec(src.slice(i))!
    i += m[0].length
    skipWs()
    let headStart = i
    let headEnd = i
    if (kind === 'if' || kind === 'elseif' || kind === 'for' || kind === 'switch' || (kind === 'catch' && src[i] === '(')) {
      if (src[i] !== '(') {
        error('QX-BLOCK-SYNTAX', s, i + 1, { tag: '{' + kw + '}', expected: '(' })
        recover()
        return null
      }
      headStart = i + 1
      i++
      const saved = prev
      prev = '('
      headEnd = js(')')
      prev = saved
      i = headEnd + 1
      skipWs()
    } else if (kind === 'case') {
      headStart = i
      const saved = prev
      prev = '('
      headEnd = js('}')
      prev = saved
      i = headEnd
      while (headEnd > headStart && /\s/.test(src[headEnd - 1])) headEnd--
      if (headEnd === headStart) {
        error('QX-BLOCK-SYNTAX', s, i + 1, { tag: '{case}', expected: 'a value' })
      }
    }
    if (src[i] !== '}') {
      error('QX-BLOCK-SYNTAX', s, Math.min(i + 1, n), { tag: '{' + kw + '}', expected: '}' })
      recover()
      return null
    }
    i++
    return { kind, start: s, end: i, headStart, headEnd }
  }

  function recover() {
    while (i < n && src[i] !== '}' && src[i] !== '<') i++
    if (src[i] === '}') i++
  }

  // ------------------------------------------------------------------ <style>
  function style() {
    const start = i
    i += 6
    const attrs: Record<string, string> = {}
    for (;;) {
      skipWs()
      if (src[i] === '>' || i >= n) break
      const a = i
      while (i < n && isId(src[i])) i++
      const name = src.slice(a, i)
      let value = ''
      if (src[i] === '=') {
        i++
        const q = src[i]
        if (q === '"' || q === "'") {
          const e = src.indexOf(q, i + 1)
          value = src.slice(i + 1, e)
          i = e + 1
        }
      }
      if (!name) {
        i++
        continue
      }
      attrs[name] = value
    }
    const contentStart = i + 1
    const close = src.indexOf('</style>', contentStart)
    const contentEnd = close < 0 ? n : close
    const end = close < 0 ? n : close + 8
    if (close < 0) error('QX-STYLE-UNCLOSED', start, contentStart)
    if (styles.length) error('QX-STYLE-DUPLICATE', start, contentStart)
    styles.push({ start, end, contentStart, contentEnd, attrs })
    blank(start, end)
    i = end
  }

  js(null, true)
  return { code: out.join(''), blocks, styles, modifiers, diagnostics, rootBlocks, rootExprs, gone, eventSignals, eventNames }
}

export function lineOf(src: string, at: number): number {
  let l = 1
  for (let k = 0; k < at && k < src.length; k++) if (src.charCodeAt(k) === 10) l++
  return l
}

export function colOf(src: string, at: number): number {
  const nl = src.lastIndexOf('\n', at - 1)
  return at - nl
}
