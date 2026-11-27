/**
 * Formatting a `.qx` file: map its non-TSX syntax to TSX placeholders, let Prettier's TypeScript
 * printer format the result, map the placeholders back, and format `<style>` with the CSS printer.
 *
 *   block              `{if (a)}A{else if (b)}B{else}C{/if}` → `<$q0 a="…">A<$q1 a="…" />B<$q2 />C</$q0>`
 *                      (an element per block, a self-closing element per `{else}`/`{catch}`; the
 *                      separator's line is dedented by one level when it is alone on it)
 *   switch             `{switch (k)}{case 1}A{default}B{/switch}` → `<$q0 a="…"><$q1 a="…">A</$q1><$q2>B</$q2></$q0>`
 *                      (a case is an element whose closing tag disappears)
 *   adjacent roots     `return <h1 /> <p />` and blocks as a result → `<$q3>…</$q3>`, removed with
 *                      its lines (content dedented) when Prettier put it in grouping parentheses,
 *                      otherwise written as `(`…`)`
 *   event names        `on:click|prevent` → `on:click$prevent`, `on:*` → `on:_`, `on:swipe:left` →
 *                      `on:swipe$left`, an event as a signal `on:scroll|throttle:100(…)` →
 *                      `on$scroll$throttle$100(…)` (same width)
 *   `<style>`          → a statement `$qs0;`, replaced by the formatted stylesheet
 *
 * Block heads are formatted as the head of an `if`/`for` statement or a parameter list, on one
 * line. Placeholder tags have the width of the tags they stand for, so Prettier breaks lines where
 * the final text needs it.
 */
import * as prettier from 'prettier'
import { type BlockTag, type StyleBlock, layout } from '@qatjs/compiler'

export type FormatOptions = prettier.Options

/** options handed to the embedded TypeScript/CSS formatting */
const PASSED = [
  'printWidth', 'tabWidth', 'useTabs', 'semi', 'singleQuote', 'jsxSingleQuote', 'quoteProps', 'trailingComma', 'bracketSpacing', 'bracketSameLine',
  'objectWrap', 'arrowParens', 'experimentalTernaries', 'experimentalOperatorPosition', 'singleAttributePerLine', 'embeddedLanguageFormatting',
] as const

/** before `(`: these make it a grouping parenthesis, not a call's */
const KEYWORDS = new Set(['return', 'throw', 'case', 'typeof', 'void', 'delete', 'await', 'yield', 'in', 'of', 'instanceof', 'else', 'do', 'default'])
const OPERATORS = '=([{,;:?!&|+-%^~<'

type Role = { kind: 'block' | 'sep' | 'case' | 'root'; open: string; close: string }
interface Edit {
  start: number
  end: number
  text: string
  /** zero-length edits at the same offset: lower first */
  order: number
}
interface Token {
  start: number
  end: number
  id: number
  close: boolean
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** a syntax error as Prettier reports it (with a code frame) */
function syntaxError(d: { message: string; line: number; col: number; endLine: number; endCol: number; code: string }): Error {
  return Object.assign(new SyntaxError(`${d.message} (${d.code})`), {
    loc: { start: { line: d.line, column: d.col }, end: { line: d.endLine, column: d.endCol } },
  })
}

/** format `.qx` source; throws a SyntaxError for code the `.qx` parser rejects */
/** an attribute's value, braces two levels deep */
const ATTRS = String.raw`(?:[^<>"'{}]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*`
/** a `<pre>` or `<textarea>` whose content is text only */
const PRESERVED = new RegExp(String.raw`(<(pre|textarea)\b${ATTRS}>)([^<>{}]*\S[^<>{}]*)(</\2>)`, 'g')

/**
 * Format a `.qx` file. The text of a `<pre>` and of a `<textarea>` is kept as written (D345):
 * Prettier fills JSX text like a paragraph, and there the spaces are the content — `<pre>  a   b</pre>`
 * came back as `<pre> a b</pre>`, another page.
 */
export async function formatQx(source: string, options: FormatOptions = {}): Promise<string> {
  const kept: string[] = []
  const held = source.replace(PRESERVED, (all, open: string, _tag: string, text: string, close: string) => (/\s{2}|^\s|\s$|\n/.test(text) ? `${open}{$qp${kept.push(text) - 1}}${close}` : all))
  const out = await formatSource(held, options)
  // (wherever Prettier put the placeholder — on a line of its own under a long opening tag — the
  // text goes back directly between the tags: what stands around it is content too)
  return kept.length ? out.replace(/>\s*\{\$qp(\d+)\}\s*<\/(pre|textarea)>/g, (_, k: string, tag: string) => `>${kept[+k]}</${tag}>`) : out
}

async function formatSource(source: string, options: FormatOptions = {}): Promise<string> {
  const L = layout(source, 'input.qx')
  if (L.diagnostics.length) throw syntaxError(L.diagnostics[0])

  const opts: prettier.Options = { endOfLine: 'lf' }
  for (const k of PASSED) if ((options as any)[k] !== undefined) (opts as any)[k] = (options as any)[k]
  // other plugins (e.g. one that sorts classes) apply to the embedded TypeScript too
  opts.plugins = (options.plugins ?? []).filter((p) => typeof p === 'string' || !(p as prettier.Plugin).parsers?.qx)
  const unit = opts.useTabs ? '\t' : ' '.repeat(opts.tabWidth ?? 2)
  const space = opts.singleQuote ? "{' '}" : '{" "}'

  // a prefix that occurs nowhere in the source: every occurrence in Prettier's output is ours
  let marker = '$q'
  for (let n = 0; source.includes(marker); n++) marker = '$q' + n.toString(36) + '_'
  const name = (id: number) => marker + id

  const [heads, sheets] = await Promise.all([
    Promise.all(L.blocks.map((t) => formatHead(t, source, opts))),
    Promise.all(L.styles.map((st) => formatStyle(source, st, opts))),
  ])

  // ------------------------------------------------------------------ .qx → TSX
  const roles: Role[] = []
  const edits: Edit[] = []
  const edit = (start: number, end: number, text: string, order = 0) => edits.push({ start, end, text, order })
  const stack: { tag: BlockTag; id: number; caseId?: number }[] = []
  L.blocks.forEach((t, k) => {
    const text = tagText(t, heads[k])
    const width = text.split('\n')[0].length
    switch (t.kind) {
      case 'if':
      case 'for':
      case 'switch':
      case 'try': {
        const id = roles.push({ kind: 'block', open: text, close: `{/${t.kind}}` }) - 1
        stack.push({ tag: t, id })
        edit(t.start, t.end, openTag(name(id), width))
        break
      }
      case 'elseif':
      case 'else':
      case 'catch': {
        const id = roles.push({ kind: 'sep', open: text, close: '' }) - 1
        edit(t.start, t.end, openTag(name(id), width, true))
        break
      }
      case 'case':
      case 'default': {
        const top = stack[stack.length - 1]
        const id = roles.push({ kind: 'case', open: text, close: '' }) - 1
        let start = t.start
        let prefix = ''
        // whitespace before the first case is not content (ast.ts)
        if (top.caseId === undefined) {
          if (!source.slice(top.tag.end, t.start).trim()) start = top.tag.end
        } else prefix = `</${name(top.caseId)}>`
        top.caseId = id
        edit(start, t.end, prefix + openTag(name(id), width))
        break
      }
      default: {
        const top = stack.pop()!
        let start = t.start
        let prefix = ''
        if (top.tag.kind === 'switch') {
          if (top.caseId !== undefined) prefix = `</${name(top.caseId)}>`
          else if (!source.slice(top.tag.end, t.start).trim()) start = top.tag.end
        }
        edit(start, t.end, `${prefix}</${name(top.id)}>`)
      }
    }
  })
  for (const r of L.roots) {
    const id = roles.push({ kind: 'root', open: '', close: '' }) - 1
    edit(r.start, r.start, `<${name(id)}>`, -1)
    edit(r.end, r.end, `</${name(id)}>`, 1)
    // between adjacent roots: a line break (not JSX text), and the blank line if there was one
    // (a gap that holds a comment — `{/* then */}` — keeps it: among an element's children it is one too)
    // (a gap that holds a comment — `{/* then */}` — keeps it as it was written: among an element's
    // children it is a comment too)
    for (const g of r.gaps) edit(g.start, g.end, source.slice(g.start, g.end).trim() ? source.slice(g.start, g.end) : /\n[^\n]*\n/.test(source.slice(g.start, g.end)) ? '\n\n' : '\n')
    // an expression among the roots, in its braces again (the scanner wrote them as parentheses):
    // within the roots' element it is a child like any other
    for (const e of r.exprs ?? []) edit(e.start, e.start + 1, '{'), edit(e.end - 1, e.end, '}')
  }
  const attrNames = new Map<string, string>()
  for (const e of L.events) {
    const original = source.slice(e.start, e.end)
    // (an identifier's characters, the same width: `on:click$prevent`, `on:_`, `on:swipe$left$once`,
    // `on:input$debounce$300`; in JS `on$scroll$throttle$100`)
    let placeholder = e.js ? original.replace(/[^\w$]/g, '$') : 'on:' + original.slice(3).replace(/[^\w$]/g, '$')
    if (source.includes(placeholder) || (attrNames.has(placeholder) && attrNames.get(placeholder) !== original)) placeholder = (e.js ? '' : 'on:') + marker + 'e' + attrNames.size
    attrNames.set(placeholder, original)
    edit(e.start, e.end, placeholder)
  }
  L.styles.forEach((st, k) => edit(st.start, st.end, `;${marker}s${k};`))

  edits.sort((a, b) => a.start - b.start || (a.start === a.end ? a.order : 0) - (b.start === b.end ? b.order : 0))
  let tsx = ''
  let at = 0
  for (const e of edits) {
    if (e.start < at) throw new Error('@qatjs/prettier-plugin: overlapping placeholders (please report this file)')
    tsx += L.code.slice(at, e.start) + e.text
    at = e.end
  }
  tsx += L.code.slice(at)

  // ------------------------------------------------------------------ format
  // (the file name makes the TypeScript parser read JSX, as the .qx parser does)
  const out = await prettier.format(tsx, { ...opts, parser: 'typescript', filepath: 'input.tsx' })

  // ------------------------------------------------------------------ TSX → .qx
  const tokenRe = new RegExp(`<(/?)${esc(marker)}(\\d+)(?:\\s+a=(?:"[^"]*"|'[^']*'))?\\s*/?>`, 'g')
  const tokens: Token[] = [...out.matchAll(tokenRe)].map((m) => ({ start: m.index, end: m.index + m[0].length, id: +m[2], close: !!m[1] }))
  const lineStarts = [0]
  for (let i = 0; i < out.length; i++) if (out[i] === '\n') lineStarts.push(i + 1)
  const lineOf = (pos: number) => {
    let lo = 0
    let hi = lineStarts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (lineStarts[mid] <= pos) lo = mid
      else hi = mid - 1
    }
    return lo
  }
  const lineEnd = (l: number) => (l + 1 < lineStarts.length ? lineStarts[l + 1] - 1 : out.length)
  const alone = (t: Token) => {
    const l = lineOf(t.start)
    return !out.slice(lineStarts[l], t.start).trim() && !out.slice(t.end, lineEnd(l)).trim()
  }
  const before = (i: number) => {
    while (i > 0 && /\s/.test(out[i - 1])) i--
    return i - 1
  }
  const after = (i: number) => {
    while (i < out.length && /\s/.test(out[i])) i++
    return i
  }
  /**
   * How a root wrapper W goes away: 'strip' — `(` W `)` where the parentheses group (return, arrow
   * body, operand), not a call's arguments; 'brace' — `{` W `}` (an attribute or child expression,
   * where the roots need parentheses of their own: `{(` … `)}`); else 'paren' — W becomes `(` … `)`.
   */
  const rootMode = (open: Token, close: Token): 'strip' | 'brace' | 'paren' => {
    if (!alone(open) || !alone(close)) return 'paren'
    const p = before(open.start)
    const n = after(close.end)
    if (out[p] === '{' && out[n] === '}') return 'brace'
    return out[p] === '(' && out[n] === ')' && grouping(p) ? 'strip' : 'paren'
  }
  /** the `(` at p groups (it is not a call's) */
  const grouping = (p: number) => {
    const q = before(p)
    if (q < 0) return true
    const c = out[q]
    if (/[\w$]/.test(c)) {
      let s = q
      while (s > 0 && /[\w$]/.test(out[s - 1])) s--
      return KEYWORDS.has(out.slice(s, q + 1))
    }
    if (c === '>') return out[q - 1] === '='
    return OPERATORS.includes(c)
  }

  const replacements: { start: number; end: number; text: string }[] = []
  const deleted = new Set<number>()
  const dedent = new Map<number, number>()
  const shift = (l: number) => dedent.set(l, (dedent.get(l) ?? 0) + 1)
  const opened = new Map<number, Token>()
  for (const t of tokens) {
    const role = roles[t.id]
    if (!role) continue
    const replace = (text: string, start = t.start) => replacements.push({ start, end: t.end, text })
    if (role.kind === 'block') replace(t.close ? role.close : role.open)
    else if (role.kind === 'sep') {
      replace(role.open)
      if (alone(t)) shift(lineOf(t.start))
    } else if (role.kind === 'case') {
      if (!t.close) replace(role.open)
      else if (alone(t)) deleted.add(lineOf(t.start))
      // `A </case>`: the space is content; at the end of a line it would not be
      else if (out[t.start - 1] === ' ') replace(space, t.start - 1)
      else replace('')
    } else if (!t.close) opened.set(t.id, t)
    else {
      const o = opened.get(t.id)!
      const mode = rootMode(o, t)
      if (mode !== 'paren') {
        const lo = lineOf(o.start)
        const lc = lineOf(t.start)
        deleted.add(lo)
        deleted.add(lc)
        for (let l = lo + 1; l < lc; l++) shift(l)
        if (mode === 'brace') {
          const p = before(o.start)
          const n = after(t.end)
          replacements.push({ start: p, end: p + 1, text: '{(' }, { start: n, end: n + 1, text: ')}' })
        }
      } else {
        replacements.push({ start: o.start, end: o.end, text: '(' })
        replace(')')
      }
    }
  }
  // lines that start inside a multi-line string or template literal keep their text
  const verbatim = new Set<number>()
  if (dedent.size)
    for (const r of layout(out, 'format.tsx').literals) for (let l = lineOf(r.start) + 1; l < lineStarts.length && lineStarts[l] < r.end; l++) verbatim.add(l)

  const byLine = new Map<number, typeof replacements>()
  for (const r of replacements) {
    const l = lineOf(r.start)
    byLine.set(l, [...(byLine.get(l) ?? []), r])
  }
  const lines: string[] = []
  for (let l = 0; l < lineStarts.length; l++) {
    if (deleted.has(l)) continue
    let line = out.slice(lineStarts[l], lineEnd(l))
    let cut = 0
    const levels = verbatim.has(l) ? 0 : (dedent.get(l) ?? 0)
    for (let k = 0; k < levels && line.startsWith(unit, cut); k++) cut += unit.length
    const indent = /^[ \t]*/.exec(line)![0].slice(cut)
    for (const r of (byLine.get(l) ?? []).sort((a, b) => b.start - a.start)) {
      const s = r.start - lineStarts[l]
      line = line.slice(0, s) + r.text.replace(/\n/g, '\n' + indent) + line.slice(r.end - lineStarts[l])
    }
    lines.push(line.slice(cut))
  }
  let text = lines.join('\n')
  for (const [placeholder, original] of [...attrNames].sort((a, b) => b[0].length - a[0].length))
    text = text.replace(new RegExp('(?<![\\w$])' + esc(placeholder) + '(?![\\w$-])', 'g'), () => original)
  text = text.replace(new RegExp(esc(marker) + 's(\\d+);?', 'g'), (_, k: string) => sheets[+k])
  // without semicolons, `const a = <p />` then `<style>` would read as adjacent roots: end the statement
  for (let i = text.indexOf('<style'); i >= 0; i = text.indexOf('<style', i + 1)) {
    let at = i
    while (at > 0 && /\s/.test(text[at - 1])) at--
    if (text[at - 1] === '>' && sheets.some((s) => text.startsWith(s, i))) {
      text = text.slice(0, at) + ';' + text.slice(at)
      i++
    }
  }
  return text
}

/** `<name a="…">` (or self-closing) as wide as `width` where possible */
function openTag(name: string, width: number, self = false): string {
  const end = self ? ' />' : '>'
  const fixed = 1 + name.length + 5 + end.length // `<` name ` a="` `"` end
  return width >= fixed ? `<${name} a="${'_'.repeat(width - fixed)}"${end}` : `<${name}${end}`
}

function tagText(t: BlockTag, head: string): string {
  switch (t.kind) {
    case 'if':
      return `{if (${head})}`
    case 'elseif':
      return `{else if (${head})}`
    case 'for':
      return `{for (${head})}`
    case 'switch':
      return `{switch (${head})}`
    case 'case':
      return `{case ${head}}`
    case 'catch':
      return head ? `{catch (${head})}` : '{catch}'
    default:
      return `{${t.kind}}`
  }
}

/** a block head through Prettier, on one line: as an `if`/`for` head, or a parameter list for `catch` */
async function formatHead(t: BlockTag, source: string, opts: prettier.Options): Promise<string> {
  const raw = source.slice(t.headStart, t.headEnd)
  if (!raw.trim()) return ''
  const [pre, post, printed] =
    t.kind === 'for' ? ['for (', ') {}', ') {\n}\n'] : t.kind === 'catch' ? ['function f(', ') {}', ') {}\n'] : ['if (', ') {}', ') {\n}\n']
  try {
    const out = await prettier.format(pre + raw + post, { ...opts, parser: 'typescript', filepath: 'input.tsx', printWidth: 100000 })
    if (out.startsWith(pre) && out.endsWith(printed)) return out.slice(pre.length, out.length - printed.length)
  } catch {
    // the compiler accepted it; keep it as written
  }
  return raw.trim()
}

const STYLE_PARSERS = new Map([['css', 'css'], ['postcss', 'css'], ['scss', 'scss'], ['less', 'less']])

/** `<style …>` with its content through Prettier's CSS/SCSS/Less printer */
async function formatStyle(source: string, st: StyleBlock, opts: prettier.Options): Promise<string> {
  const open = source.slice(st.start, st.contentStart).replace(/\s+/g, ' ').replace(/ ?>$/, '>')
  const content = source.slice(st.contentStart, st.contentEnd)
  if (!content.trim()) return `${open}</style>`
  const parser = STYLE_PARSERS.get(st.attrs.lang ?? 'css')
  // a language Prettier has no printer for (the indented `sass` syntax): kept as written
  if (!parser) return source.slice(st.start, st.end)
  const css = await prettier.format(content, { ...opts, parser })
  return `${open}\n${css}</style>`
}
