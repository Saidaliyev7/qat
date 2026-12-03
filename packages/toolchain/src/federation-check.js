// `qatjs federate check` (D371): before a deploy, does a remote's new build fit a shell's build — by
// what the shell uses of it. Three parts:
//
//   shellUses()  what a shell's build records in its qat.json (`consumes`, version 1): the exposes
//                it mounts and imports, each use of a custom element in its templates (the props it
//                passes, the events it listens to, a spread), what could not be followed, and each
//                remote's contract as it was read at the shell's build
//   classify()   pure: those uses against what the new build offers (its exposes, its
//                custom-elements.json, its `uses` against the shell's trimmed core) → findings,
//                each compatible, incompatible or unknown
//   fits()       reads the two builds (folders, qat.json files or URLs) and classifies
//
// Unknown is a verdict: what cannot be decided from the files is said, with its place.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { QatFederationError, plan } from '@qatjs/federate/boot'
import { leftOut } from '@qatjs/federate/units'
import { toURLPath } from './paths.js'

/**
 * @typedef {{ at: string, props: Record<string, string | number | boolean | null>, events: string[], open?: true }} Use
 *   one element in a template: each prop with its value when it is a literal (null: computed), the
 *   events listened to, `open` when props are spread onto it
 * @typedef {{ props: Record<string, { type?: string, required?: true }>, events: Record<string, string> }} Element
 * @typedef {Record<string, Element>} Contract a remote's elements by tag (custom-elements.json, as read)
 * @typedef {{ at: string, what: string }} Unknown
 * @typedef {{ url?: string, build?: string, contract?: string, facts?: number, offered?: string[], elements?: Contract, exposes: Record<string, string[]>, unknown: Unknown[] }} Consumed
 *   (`offered`, `elements`: the remote's exposes and contract when the shell was built; absent: not read)
 * @typedef {{ version: 1, remotes: Record<string, Consumed>, elements: Record<string, Use[]>, unknown: Unknown[] }} Consumes
 * @typedef {{ verdict: 'compatible' | 'incompatible' | 'unknown', code: string, text: string, at?: string[], tag?: string, name?: string }} Finding
 */

/** the version of `consumes` this toolchain writes and reads */
export const CONSUMES = 1
/** the version of the facts a remote's custom-elements.json carries (1: a required prop is marked) */
export const FACTS = 1

const camel = (/** @type {string} */ s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase())
/** attributes every element has: never a remote's prop */
/** (and a scoped style's mark, `q-1u8t8w`) */
const GLOBAL = /^(class|style|id|slot|part|hidden|title|lang|dir|role|tabindex|draggable|inert|is|key|ref|(data|aria|q)-.*)$/i
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])

/**
 * A compiled template's markup as a tree (the compiler's own output: elements, text, `<!>`):
 * each node's tag ('' for text and comments), its attributes and its children.
 * @param {string} html
 */
function tree(html) {
  /** @typedef {{ tag: string, attrs: Record<string, string | true>, kids: N[] }} N */
  /** @type {N} */ const top = { tag: '', attrs: {}, kids: [] }
  const stack = [top]
  const re = /<!(?:--[\s\S]*?--)?>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+))?)*)\s*\/?>|[^<]+/g
  for (const m of html.matchAll(re)) {
    const up = stack[stack.length - 1]
    if (m[1]) {
      // (a closing tag closes the nearest open element of its name)
      const i = stack.findLastIndex((n) => n.tag === m[1])
      if (i > 0) stack.length = i
    } else if (m[2]) {
      /** @type {N} */ const n = { tag: m[2], attrs: {}, kids: [] }
      for (const a of (m[3] ?? '').matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g)) n.attrs[a[1]] = (a[2] ?? a[3] ?? a[4]) === undefined ? true : String(a[2] ?? a[3] ?? a[4]).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
      up.kids.push(n)
      if (!VOID.has(m[2]) && !m[0].endsWith('/>')) stack.push(n)
    } else up.kids.push({ tag: '', attrs: {}, kids: [] })
  }
  return top
}

/**
 * A component file's uses of custom elements, from its compile with `ir: true` (each template's
 * markup and operations) and its `<Dynamic>` usages.
 * @param {string} source @param {string} file its path from the app
 * @param {{ ir?: any[], usages?: any[] }} meta
 * @returns {{ elements: Record<string, Use[]>, unknown: Unknown[] }}
 */
export function templateUses(source, file, meta) {
  /** @type {Record<string, Use[]>} */ const elements = {}
  /** @type {Unknown[]} */ const unknown = []
  const lineAt = (/** @type {number} */ i) => source.slice(0, i).split('\n').length
  /**
   * where an element opens: the last `<tag` at or above its first operation's line; one with no
   * operation has no place in the IR — its tags in the source, in order
   */
  const taken = new Set()
  const lineOf = (/** @type {string} */ tag, /** @type {number} */ upTo) => {
    let hit = 0
    for (const m of source.matchAll(new RegExp(`<${tag.replace(/[.]/g, '\\.')}(?![\\w.-])`, 'g'))) {
      const l = lineAt(m.index)
      if (upTo ? l > upTo : hit) break
      if (upTo || !taken.has(tag + ':' + l)) hit = l
    }
    return taken.add(tag + ':' + hit), hit || upTo
  }
  /** @type {{ tag: string, use: Use, line: number }[]} */ const found = []
  for (const t of meta.ir ?? []) {
    const top = tree(t.html)
    const root = top.kids.length === 1 ? top.kids[0] : top
    /** @type {Map<any, { tag: string, use: Use, line: number }>} */ const byNode = new Map()
    const walk = (/** @type {any} */ n) => {
      if (n.tag.includes('-') && !n.tag.startsWith('qat-')) {
        /** @type {Use} */ const use = { at: '', props: {}, events: [] }
        for (const [k, v] of Object.entries(n.attrs)) if (!GLOBAL.test(k)) use.props[camel(k)] = v
        const e = { tag: n.tag, use, line: 0 }
        byNode.set(n, e), found.push(e)
      }
      n.kids.forEach(walk)
    }
    walk(root)
    for (const op of t.ops) {
      let n = root
      for (const i of op.path) n = n?.kids[i]
      const e = n && byNode.get(n)
      if (!e) continue
      if (!e.line || op.line < e.line) e.line = op.line
      const name = camel(op.name)
      if (op.kind === 'spread') e.use.open = true
      else if (op.kind === 'event') e.use.events.includes(op.name) || e.use.events.push(op.name)
      else if ((op.kind === 'prop' || op.kind === 'attr' || op.kind === 'bind') && !GLOBAL.test(op.name)) {
        // (a value that never changes and is set as a property is written as the attribute too:
        // `max="5"` for 5, `auto-apply=""` for true; anything else is computed)
        const v = e.use.props[name]
        e.use.props[name] = op.dynamic || v === undefined ? null : v === '' || v === true ? true : /^-?\d+(\.\d+)?$/.test(String(v)) ? Number(v) : v
      }
    }
  }
  for (const e of found) if (e.line) e.line = lineOf(e.tag, e.line)
  for (const e of found) {
    e.use.at = `${file}:${e.line || lineOf(e.tag, 0)}`
    ;(elements[e.tag] ??= []).push(e.use)
  }
  // <Dynamic component="pay-button"> is that element; a name computed at run time cannot be followed
  for (const u of meta.usages ?? []) {
    if (u.name !== 'Dynamic') continue
    const at = `${file}:${lineAt(u.start)}`
    const named = (u.attrs ?? []).find((/** @type {any} */ a) => a.key === 'component' || a.key === 'tag')
    if (!named) continue
    const text = source.slice(named.start, named.end).replace(/^[\w:]+\s*=\s*/, '')
    const literal = /^(?:\{\s*)?(['"`])([^'"`$]*)\1(?:\s*\})?$/.exec(text)?.[2]
    if (literal !== undefined) {
      if (!literal.includes('-')) continue
      const rest = (u.attrs ?? []).filter((/** @type {any} */ a) => a !== named && !a.key.includes(':') && !GLOBAL.test(a.key) && a.key !== 'children')
      ;(elements[literal] ??= []).push({ at, props: Object.fromEntries(rest.map((/** @type {any} */ a) => [camel(a.key), null])), events: u.events ?? [] })
    } else if (!/^\{\s*[A-Z][\w$.]*\s*\}$/.test(text)) unknown.push({ at, what: `<Dynamic ${text.length > 40 ? named.key + '={…}' : named.key + '=' + text}>: the element is named at run time` })
  }
  return { elements, unknown }
}

/**
 * A module's `remote()` and `expose()` calls (@qatjs/federate): the exposes named by literals, and
 * the calls whose remote or module is computed.
 * @param {string} source @param {string} file
 * @returns {{ exposes: { remote: string, key: string, at: string }[], unknown: (Unknown & { remote?: string })[] }}
 */
export function exposeCalls(source, file) {
  /** @type {{ remote: string, key: string, at: string }[]} */ const exposes = []
  /** @type {(Unknown & { remote?: string })[]} */ const unknown = []
  if (!/['"]@qatjs\/federate['"]/.test(source)) return { exposes, unknown }
  for (const m of source.matchAll(/(?<![.\w$])(remote|expose)\s*\(/g)) {
    const line = source.slice(0, m.index).split('\n')
    // (not a comment's example, nor a declaration)
    if (/^\s*(\/\/|\*|\/\*)|\bfunction\s*$/.test(line[line.length - 1])) continue
    const at = `${file}:${line.length}`
    const rest = source.slice(m.index + m[0].length)
    const first = /^\s*(['"`])([^'"`$]*)\1\s*([,)])/.exec(rest)
    if (!first) {
      unknown.push({ at, what: `${m[1]}(…): the remote is named at run time` })
      continue
    }
    const second = first[3] === ')' ? null : /^\s*(['"`])([^'"`$]*)\1\s*[,)]/.exec(rest.slice(first[0].length))
    if (second || (first[3] === ')' && m[1] === 'remote')) exposes.push({ remote: first[2], key: (second?.[2] ?? './routes').replace(/^(?!\.\/)\/?/, './'), at })
    else unknown.push({ remote: first[2], at, what: `${m[1]}('${first[2]}', …): the module is named at run time` })
  }
  return { exposes, unknown }
}

/** a remote's elements from its custom-elements.json: each tag's props (type, required) and events (detail type) */
export function offered(/** @type {any} */ cem) {
  /** @type {Contract} */ const out = {}
  for (const m of cem?.modules ?? [])
    for (const d of m.declarations ?? []) {
      if (!d.customElement || !d.tagName) continue
      out[d.tagName] = {
        props: Object.fromEntries((d.members ?? []).filter((/** @type {any} */ x) => x.kind === 'field').map((/** @type {any} */ x) => [x.name, { ...(x.type?.text ? { type: x.type.text } : {}), ...(x.required ? { required: true } : {}) }])),
        events: Object.fromEntries((d.events ?? []).map((/** @type {any} */ e) => [e.name, /^CustomEvent<([\s\S]*)>$/.exec(e.type?.text ?? '')?.[1] ?? 'unknown'])),
      }
    }
  return out
}

const SIMPLE = /^(string|number|boolean|bigint|null|undefined|void|true|false|'[^']*'|"[^"]*"|-?\d+(\.\d+)?)$/
const ANY = /^(any|unknown)$/
const norm = (/** @type {string | undefined} */ t) => (t ?? 'any').replace(/\s+/g, ' ').trim()
/** a type's members when it is a union of primitives and literals, else null */
const members = (/** @type {string} */ t) => {
  const parts = t.split('|').map((x) => x.trim()).filter(Boolean)
  return parts.length && parts.every((p) => SIMPLE.test(p)) ? parts.map((p) => (p === 'void' ? 'undefined' : p.replace(/^"(.*)"$/, "'$1'"))) : null
}
const kindOf = (/** @type {string} */ m) => (m[0] === "'" ? 'string' : /^-?\d/.test(m) ? 'number' : m === 'true' || m === 'false' ? 'boolean' : null)
const covers = (/** @type {string[]} */ set, /** @type {string} */ m) => set.includes(m) || set.includes(String(kindOf(m))) || (m === 'boolean' && set.includes('true') && set.includes('false'))

/**
 * How a type changed, as far as its text says: 'same', 'wider' (every value it took, it takes),
 * 'narrower' (it takes less), 'other' (neither holds the other), or null — not decidable: only
 * `any`/`unknown` and unions of primitives and literals are compared; an object, an array, a
 * named or generic type is compared as text alone.
 * @param {string | undefined} was @param {string | undefined} now
 * @returns {'same' | 'wider' | 'narrower' | 'other' | null}
 */
export function typeChange(was, now) {
  const a = norm(was)
  const b = norm(now)
  if (a === b || (ANY.test(a) && ANY.test(b))) return 'same'
  if (ANY.test(b)) return 'wider'
  if (ANY.test(a)) return 'narrower'
  const x = members(a)
  const y = members(b)
  if (!x || !y) return null
  const wider = x.every((m) => covers(y, m))
  const narrower = y.every((m) => covers(x, m))
  return wider && narrower ? 'same' : wider ? 'wider' : narrower ? 'narrower' : 'other'
}

/** does a literal fit a type? (null: the type is not one that can be compared) */
const fitsValue = (/** @type {string | undefined} */ type, /** @type {string | number | boolean} */ v) => {
  const t = norm(type)
  if (ANY.test(t)) return true
  const set = members(t)
  return set ? covers(set, typeof v === 'string' ? `'${v}'` : String(v)) : null
}

const places = (/** @type {{ at: string }[]} */ uses) => [...new Set(uses.map((u) => u.at))]
const said = (/** @type {{ at: string }[]} */ uses) => places(uses).join(', ')
/** a verb for one place or several: `passes`, `pass` */
const s = (/** @type {{ at: string }[]} */ uses, /** @type {string} */ verb) => (places(uses).length > 1 ? verb : verb + (/(s|o)$/.test(verb) ? 'es' : 's'))

/**
 * A remote's new build against a shell's build, by what the shell uses (pure).
 * @param {{
 *   name: string, shell: string,
 *   uses: { exposes: Record<string, string[]>, elements: Record<string, Use[]>, unknown: Unknown[] } | null,
 *   was: { exposes?: string[], elements: Contract, facts: boolean } | null,
 *   now: { exposes: string[], elements: Contract | null, facts: boolean, units?: string[], framework?: string },
 *   core?: { trimmed?: string[], events?: string[] } | null,
 * }} o
 *   `uses`: the shell's record (null: its qat.json has none); `was`: the remote's contract the shell
 *   was built against, or its running build's (null: not known); `now`: the new build; `core`: the
 *   shell's shared core
 * @returns {Finding[]}
 */
export function classify({ name, shell, uses, was, now, core = null }) {
  /** @type {Finding[]} */ const out = []
  const add = (/** @type {Finding['verdict']} */ verdict, /** @type {string} */ code, /** @type {string} */ text, /** @type {Partial<Finding>} */ more = {}) => void out.push({ verdict, code, text, ...more })

  // runtime units: the boot's rule (leftOut), before the deploy
  if (core?.trimmed) {
    if ((now.framework ?? 'qat') === 'qat' && !now.units) add('unknown', 'units-unrecorded', `the new build's qat.json does not say which runtime units it uses; ${shell}'s core is trimmed`)
    for (const u of (now.units ?? []).filter((u) => leftOut(core, u))) add('incompatible', 'unit', `the new build needs the unit \`${u}\`; ${shell}'s core does not carry it (rebuild ${shell.split('@')[0]}, or build it with --full-core)`, { name: u })
  }

  if (!uses) {
    add('unknown', 'unrecorded', `${shell}'s qat.json does not record what it uses of its remotes (\`consumes\`): build it with this qatjs federate`)
    return out
  }

  // exposes
  for (const [key, at] of Object.entries(uses.exposes))
    if (!now.exposes.includes(key)) add('incompatible', 'expose-removed', `${at.join(', ')} ${at.length > 1 ? 'load' : 'loads'} \`${key}\`; the new build does not expose it`, { at, name: key })
  if (was?.exposes) {
    for (const key of now.exposes) if (!was.exposes.includes(key)) add('compatible', 'expose-added', `the expose \`${key}\` was added`, { name: key })
    for (const key of was.exposes) if (!now.exposes.includes(key) && !uses.exposes[key]) add('compatible', 'expose-removed', `the expose \`${key}\` was removed; ${shell} does not load it`, { name: key })
  }

  // elements
  if (!now.elements) add('unknown', 'contract-unread', `the new build's custom-elements.json could not be read: its elements are not checked`)
  const offer = now.elements ?? {}
  const mine = new Set([...Object.keys(was?.elements ?? {}), ...Object.keys(offer), ...Object.keys(uses.elements).filter((t) => t.startsWith(name + '-'))])
  /** @type {Use[]} */ const untyped = []
  let usedAny = false
  for (const tag of now.elements ? [...mine].sort() : []) {
    const used = uses.elements[tag] ?? []
    const a = was?.elements[tag]
    const b = offer[tag]
    const el = `<${tag}>`
    if (!b) {
      if (used.length) add('incompatible', 'element-removed', `${said(used)} ${s(used, 'use')} ${el}; the new build does not define it`, { at: places(used), tag })
      else add('compatible', 'element-removed', `${el} was removed; ${shell} does not use it`, { tag })
      continue
    }
    if (!used.length) {
      if (was && !a) add('compatible', 'element-added', `${el} was added`, { tag })
      else if (a && JSON.stringify(a) !== JSON.stringify(b)) add('compatible', 'element-unused', `${el} changed; ${shell} does not use it`, { tag })
      continue
    }
    usedAny = true
    const passing = (/** @type {string} */ p) => used.filter((u) => Object.keys(u.props).some((k) => camel(k) === camel(p)))
    const valueOf = (/** @type {Use} */ u, /** @type {string} */ p) => u.props[/** @type {string} */ (Object.keys(u.props).find((k) => camel(k) === camel(p)))]
    for (const p of new Set([...Object.keys(a?.props ?? {}), ...Object.keys(b.props)])) {
      const x = a?.props[p]
      const y = b.props[p]
      const by = passing(p)
      const spread = used.filter((u) => u.open && !by.includes(u))
      const without = used.filter((u) => !u.open && !by.includes(u))
      const more = { tag, name: p }
      if (!y) {
        if (by.length) add('incompatible', 'prop-removed', `${said(by)} ${s(by, 'pass')} \`${p}\` to ${el}; the new build does not take it`, { at: places(by), ...more })
        else if (!spread.length) add('compatible', 'prop-removed', `${el}: the prop \`${p}\` was removed; ${shell} does not pass it`, more)
        if (spread.length) add('unknown', 'spread', `${said(spread)} ${s(spread, 'spread')} props onto ${el}: whether \`${p}\`, which was removed, is among them cannot be followed`, { at: places(spread), ...more })
        continue
      }
      if (y.required && !x?.required) {
        // (with no earlier contract for the element it is not known to be new: required, all the same)
        const how = x ? 'now required' : a ? 'a new required prop' : 'required'
        if (!x || was?.facts) {
          if (without.length) add('incompatible', 'prop-required', `${el}: \`${p}\` is ${how}; ${said(without)} ${s(without, 'do')} not pass it`, { at: places(without), ...more })
          else if (!spread.length && a) add('compatible', 'prop-required', `${el}: \`${p}\` is ${how}; ${shell} passes it`, more)
        } else if (without.length) add('unknown', 'prop-required', `${el}: \`${p}\` is required and ${said(without)} ${s(without, 'do')} not pass it; whether it was required before is not recorded`, { at: places(without), ...more })
        if (spread.length) add('unknown', 'spread', `${said(spread)} ${s(spread, 'spread')} props onto ${el}: whether \`${p}\`, which is required, is among them cannot be followed`, { at: places(spread), ...more })
      } else if (a && !x) add('compatible', 'prop-added', `${el}: an optional prop \`${p}\` was added`, more)
      if (!by.length) {
        if (x && typeChange(x.type, y.type) !== 'same') add('compatible', 'prop-type', `${el}: the type of \`${p}\` changed; ${shell} does not pass it`, more)
        continue
      }
      // its type, against what is passed: a literal by its value, a computed value by how the type changed
      const change = x ? typeChange(x.type, y.type) : null
      const literal = by.filter((u) => valueOf(u, p) !== null)
      const computed = by.filter((u) => valueOf(u, p) === null)
      const wrong = literal.filter((u) => fitsValue(y.type, /** @type {any} */ (valueOf(u, p))) === false)
      for (const u of wrong) add('incompatible', 'prop-type', `${u.at} passes ${JSON.stringify(valueOf(u, p))} as \`${p}\` to ${el}; the new build takes \`${norm(y.type)}\``, { at: [u.at], ...more })
      const undecided = literal.filter((u) => fitsValue(y.type, /** @type {any} */ (valueOf(u, p))) === null)
      const open = [...computed, ...undecided]
      if (!x) untyped.push(...(ANY.test(norm(y.type)) ? [] : open))
      else if (change === 'wider') add('compatible', 'prop-type', `${el}: the type of \`${p}\` was widened from \`${norm(x.type)}\` to \`${norm(y.type)}\``, more)
      else if (change === 'narrower' || change === 'other') {
        if (computed.length) add('incompatible', 'prop-type', `${el}: the type of \`${p}\` was narrowed from \`${norm(x.type)}\` to \`${norm(y.type)}\`; ${said(computed)} ${s(computed, 'pass')} a value computed at run time`, { at: places(computed), ...more })
        else if (!wrong.length) add('compatible', 'prop-type', `${el}: the type of \`${p}\` was narrowed from \`${norm(x.type)}\` to \`${norm(y.type)}\`; what ${shell} passes still fits`, more)
      } else if (change === null && open.length) add('unknown', 'prop-type', `${el}: the type of \`${p}\` changed from \`${norm(x.type)}\` to \`${norm(y.type)}\`, which cannot be compared (only unions of primitives and literals are); ${said(open)} ${s(open, 'pass')} it`, { at: places(open), ...more })
    }
    for (const e of new Set([...Object.keys(a?.events ?? {}), ...Object.keys(b.events)])) {
      const x = a?.events[e]
      const y = b.events[e]
      const hears = used.filter((u) => u.events.includes(e))
      const more = { tag, name: e }
      if (y === undefined) {
        if (hears.length) add('incompatible', 'event-removed', `${said(hears)} ${s(hears, 'listen')} to \`${e}\` on ${el}; the new build does not offer it`, { at: places(hears), ...more })
        else add('compatible', 'event-removed', `${el}: the event \`${e}\` was removed; ${shell} does not listen to it`, more)
      } else if (a && x === undefined) add('compatible', 'event-added', `${el}: an event \`${e}\` was added`, more)
      else if (x !== undefined && hears.length && norm(x) !== norm(y)) {
        // (what a handler is given: the other way round — a detail that may be more is the break)
        const change = ANY.test(norm(x)) || ANY.test(norm(y)) ? null : typeChange(x, y)
        if (change === 'wider' || change === 'other') add('incompatible', 'event-type', `${el}: \`${e}\` carried \`${norm(x)}\` and now carries \`${norm(y)}\`; ${said(hears)} ${s(hears, 'listen')} to it`, { at: places(hears), ...more })
        else if (change === null) add('unknown', 'event-type', `${el}: what \`${e}\` carries changed from \`${norm(x)}\` to \`${norm(y)}\`, which cannot be compared; ${said(hears)} ${s(hears, 'listen')} to it`, { at: places(hears), ...more })
        else if (change === 'narrower') add('compatible', 'event-type', `${el}: \`${e}\` carries less (\`${norm(y)}\`, was \`${norm(x)}\`)`, more)
      }
    }
    if (!a) {
      // no earlier contract for it: a name the new build does not declare may never have been one
      for (const u of used) {
        const props = Object.keys(u.props).filter((k) => !Object.keys(b.props).some((p) => camel(p) === camel(k)))
        const events = u.events.filter((e) => !(e in b.events))
        if (props.length) add('unknown', 'undeclared', `${u.at} passes ${props.map((p) => `\`${p}\``).join(', ')} to ${el}, which the new build does not declare; whether an earlier build did is not known`, { at: [u.at], tag })
        if (events.length) add('unknown', 'undeclared', `${u.at} listens to ${events.map((p) => `\`${p}\``).join(', ')} on ${el}, which the new build does not declare (an element's own DOM events are not in a contract); whether an earlier build did is not known`, { at: [u.at], tag })
        if (u.open) add('unknown', 'spread', `${u.at} spreads props onto ${el}: what is passed cannot be followed`, { at: [u.at], tag })
      }
    }
  }
  if (untyped.length) add('unknown', 'types-unread', `${places(untyped).length} use${places(untyped).length > 1 ? 's pass' : ' passes'} computed values whose types could not be compared: ${name}'s contract was not read when ${shell.split('@')[0]} was built (pass --running) (${said(untyped)})`, { at: places(untyped) })
  if (usedAny && !now.facts) add('unknown', 'required-unmarked', `the new build's contract does not mark required props (built by an older qatjs): a new required prop would not be seen`)
  // an element the shell uses that no contract read names: it may have been this remote's
  if (!was && now.elements) {
    const loose = Object.keys(uses.elements).filter((t) => !mine.has(t))
    if (loose.length && now.framework === 'qat') add('unknown', 'unattributed', `${loose.map((t) => `<${t}>`).join(', ')}: ${shell} uses ${loose.length > 1 ? 'them' : 'it'}, and ${name}'s contract was not read when ${shell.split('@')[0]} was built: whether an earlier build of ${name} defined ${loose.length > 1 ? 'them' : 'it'} is not known (pass --running)`)
  }

  if (uses.unknown.length) add('unknown', 'dynamic', `${uses.unknown.length} dynamic use${uses.unknown.length > 1 ? 's' : ''} of ${name} could not be followed (${uses.unknown.map((u) => `${u.at}: ${u.what}`).join('; ')})`, { at: uses.unknown.map((u) => u.at) })
  return out
}

/** the worst of the findings */
export const resultOf = (/** @type {Finding[]} */ findings) => (findings.some((f) => f.verdict === 'incompatible') ? 'incompatible' : findings.some((f) => f.verdict === 'unknown') ? 'unknown' : 'compatible')

const isURL = (/** @type {string} */ w) => /^https?:\/\//.test(w)
const getJSON = async (/** @type {string} */ url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(5000) })
  if (!r.ok) throw Object.assign(Error(`${url}: ${r.status}`), { status: r.status })
  return r.json()
}

/**
 * A build, read: its qat.json and the custom-elements.json beside it. `where` is a URL of a
 * qat.json (or of its folder), a qat.json file, a build folder, or an app folder (its dist/).
 * `elements`: the contract; {} when the build has none; null when it names one that cannot be read.
 * @param {string} where
 * @returns {Promise<{ where: string, manifest: any, elements: Contract | null }>}
 */
export async function readBuild(where) {
  let manifest
  let cem = null
  let missing = false
  if (isURL(where)) {
    const url = /\.json(\?.*)?$/.test(where) ? where : where.replace(/\/?$/, '/qat.json')
    try {
      manifest = await getJSON(url)
    } catch (e) {
      throw new Error(`qatjs federate check: ${url} could not be read (${/** @type {any} */ (e)?.message ?? e})`)
    }
    try {
      cem = await getJSON(new URL('custom-elements.json', url).href)
    } catch (e) {
      missing = /** @type {any} */ (e)?.status === 404
    }
    where = url
  } else {
    const file = [where, join(where, 'qat.json'), join(where, 'dist/qat.json')].find((f) => existsSync(f) && statSync(f).isFile())
    if (!file) throw new Error(`qatjs federate check: no qat.json at ${where} (a build folder, a qat.json, or its URL)`)
    try {
      manifest = JSON.parse(readFileSync(file, 'utf8'))
    } catch (e) {
      throw new Error(`qatjs federate check: ${file} is not JSON (${/** @type {any} */ (e)?.message ?? e})`)
    }
    const beside = join(file, '../custom-elements.json')
    missing = !existsSync(beside)
    if (!missing) cem = JSON.parse(readFileSync(beside, 'utf8'))
    where = file
  }
  if (!manifest?.name || !manifest.exposes) throw new Error(`qatjs federate check: ${where} is not a qat.json (no name, no exposes)`)
  return { where, manifest, elements: cem ? offered(cem) : missing && !manifest.contract ? {} : null }
}

const label = (/** @type {any} */ m) => (m.build ? `${m.name}@${m.build.slice(0, 7)}` : m.name)

/**
 * One remote's new build against a shell's build.
 * @param {{ manifest: any }} shell @param {{ where?: string, manifest: any, elements: Contract | null }} remote
 * @param {{ manifest: any, elements: Contract | null } | null} [running] the remote's build the shell runs now
 */
export function fit(shell, remote, running = null) {
  const sm = shell.manifest
  const rm = remote.manifest
  const who = label(sm)
  /** @type {Consumes | undefined} */ const c = sm.consumes?.version === CONSUMES ? sm.consumes : undefined
  // (the shell names its remotes itself: by that name, else by the manifest's)
  const key = c && (rm.name in c.remotes ? rm.name : Object.keys(c.remotes).find((k) => c.remotes[k].url && isURL(String(remote.where ?? '')) && c.remotes[k].url === remote.where))
  const mine = c && key ? c.remotes[key] : undefined
  /** @type {Finding[]} */ const findings = []
  if (sm.consumes && !c) findings.push({ verdict: 'unknown', code: 'unrecorded', text: `${who}'s qat.json records what it uses in a newer form (consumes ${sm.consumes.version}) than this qatjs reads (${CONSUMES})` })
  else if (c && !mine) findings.push({ verdict: 'unknown', code: 'not-a-remote', text: `${who} names no remote \`${rm.name}\` (its remotes: ${Object.keys(c.remotes).join(', ') || 'none'}): only its elements and its core are checked` })
  const was = running
    ? { exposes: Object.keys(running.manifest.exposes), elements: running.elements ?? {}, facts: running.manifest.facts >= FACTS }
    : mine?.elements
      ? { exposes: mine.offered, elements: mine.elements, facts: /** @type {number} */ (mine.facts) >= FACTS }
      : null
  // the boot's own plan: a singleton on two majors does not start the page
  try {
    plan({ name: sm.name, shared: sm.shared ?? {}, url: 'http://shell.invalid/' }, { [rm.name]: { ...rm, url: 'http://remote.invalid/qat.json' } })
  } catch (e) {
    if (!(e instanceof QatFederationError)) throw e
    for (const [pkg, list] of Object.entries(e.conflicts)) findings.push({ verdict: 'incompatible', code: 'version', text: `${pkg} must have one major version on the page: ${list.map(([w, v]) => `${w} has ${v}`).join(', ')}`, name: pkg })
  }
  findings.push(
    ...classify({
      name: rm.name,
      shell: who,
      uses: c ? { exposes: mine?.exposes ?? {}, elements: c.elements, unknown: [...(mine?.unknown ?? []), ...c.unknown] } : sm.consumes ? { exposes: {}, elements: {}, unknown: [] } : null,
      was,
      now: { exposes: Object.keys(rm.exposes), elements: remote.elements, facts: rm.facts >= FACTS, units: rm.uses, framework: rm.framework ?? 'qat' },
      core: sm.shared?.['@qatjs/core'] ?? null,
    }),
  )
  const order = { compatible: 0, incompatible: 1, unknown: 2 }
  findings.sort((a, b) => order[a.verdict] - order[b.verdict])
  const result = resultOf(findings)
  const kept = running?.manifest.build ?? mine?.build
  return {
    remote: { name: rm.name, build: rm.build ?? null },
    shell: { name: sm.name, build: sm.build ?? null },
    running: kept && kept !== rm.build ? kept : null,
    result,
    findings,
  }
}

/**
 * `qatjs federate check`: each remote's new build against the shell's build.
 * @param {{ shell: string, remotes?: string[], running?: string | null }} o
 *   `remotes`: where each new build is (none: every remote the shell names, at the URL it was built with)
 */
export async function fits({ shell, remotes = [], running = null }) {
  const sh = await readBuild(shell)
  if (!remotes.length) {
    remotes = Object.values(sh.manifest.consumes?.remotes ?? {}).map((/** @type {any} */ r) => r.url).filter(Boolean)
    if (!remotes.length) throw new Error(`qatjs federate check: ${sh.where} names no remote's URL (give --remote <its new build>)`)
  }
  if (running && remotes.length !== 1) throw new Error('qatjs federate check: --running is one remote\'s running build: give one --remote')
  const run = running ? await readBuild(running) : null
  const checks = []
  for (const w of remotes) checks.push(fit(sh, await readBuild(w), run))
  const all = checks.map((c) => c.result)
  return { schema: 1, result: all.includes('incompatible') ? 'incompatible' : all.includes('unknown') ? 'unknown' : 'compatible', checks }
}

/** the checks as text: a line per finding, then the result */
export function formatFits(/** @type {Awaited<ReturnType<typeof fits>>} */ r) {
  const at = (/** @type {{ name: string, build: string | null }} */ p) => (p.build ? `${p.name}@${p.build.slice(0, 7)}` : p.name)
  return r.checks
    .map((c) => {
      const lines = [`${at(c.remote)} → ${at(c.shell)}`, ...c.findings.map((f) => `${f.verdict.padEnd(12)}  ${f.text}`)]
      const tail = c.result === 'incompatible' ? (c.running ? `keep ${c.remote.name}@${c.running.slice(0, 7)} for ${at(c.shell)}` : `do not deploy ${at(c.remote)} to ${at(c.shell)}`) : c.result === 'unknown' ? `nothing found that breaks ${at(c.shell)}, and not everything could be decided` : `${at(c.remote)} fits ${at(c.shell)}`
      return [...lines, `${'result'.padEnd(12)}  ${c.result} — ${tail}`].join('\n')
    })
    .join('\n\n')
}

/** the app's sources below `dir` (a build without graph.json) */
function sourcesOf(/** @type {string} */ dir, /** @type {string[]} */ out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) e.name !== 'node_modules' && !e.name.startsWith('.') && sourcesOf(p, out)
    else if (/\.(qx|tsx|jsx|m?[jt]s)$/.test(e.name) && !/\.d\.ts$|\.(test|spec)\.[jt]sx?$/.test(e.name)) out.push(p)
  }
  return out
}

/**
 * What a shell uses of its remotes, for its qat.json (`consumes`): read from the modules its build
 * reached (dist/graph.json's; without one, everything under src/), each compiled once more for its
 * templates, and from each remote's qat.json and custom-elements.json as they are now.
 * @param {string} root @param {any} fed readFederation's @param {string} outDir
 * @param {(source: string, file: string) => { meta: any, diagnostics: any[] }} compile
 * @returns {Promise<Consumes>}
 */
export async function shellUses(root, fed, outDir, compile) {
  /** @type {Consumes} */ const out = { version: CONSUMES, remotes: {}, elements: {}, unknown: [] }
  for (const [name, url] of Object.entries(fed.remotes)) out.remotes[name] = { url: String(url), exposes: {}, unknown: [] }
  const expose = (/** @type {string} */ remote, /** @type {string} */ key, /** @type {string} */ at) => {
    const list = (out.remotes[remote] ??= { exposes: {}, unknown: [] }).exposes
    if (!(list[key] ??= []).includes(at)) list[key].push(at)
  }
  /** @type {string[]} */ let files
  const graph = join(outDir, 'graph.json')
  if (existsSync(graph)) {
    const g = JSON.parse(readFileSync(graph, 'utf8'))
    files = g.nodes.filter((/** @type {any} */ n) => n.kind === 'module' && existsSync(join(root, n.id))).map((/** @type {any} */ n) => n.id)
    // (a module that imports `payments/routes` by its specifier: the graph's edge)
    for (const [a, k, b] of g.edges) {
      const m = k === 'imports' && !a.includes('#') && /^([^/#]+):qat\.federate\.js#(.+)$/.exec(b)
      if (m) expose(m[1], m[2], a)
    }
  } else files = existsSync(join(root, 'src')) ? sourcesOf(join(root, 'src')).map((f) => toURLPath(f.slice(root.length + 1))) : []
  for (const file of files.sort()) {
    const source = readFileSync(join(root, file), 'utf8')
    const calls = exposeCalls(source, file)
    for (const e of calls.exposes) expose(e.remote, e.key, e.at)
    for (const { remote, ...u } of calls.unknown) (remote && out.remotes[remote] ? out.remotes[remote].unknown : out.unknown).push(u)
    if (!/\.(qx|tsx|jsx)$/.test(file)) continue
    let meta = null
    try {
      meta = compile(source, join(root, file)).meta
    } catch {}
    if (!meta?.ir) {
      if (/<[a-z][\w.]*-[\w.-]*|<Dynamic\b/.test(source)) out.unknown.push({ at: file + ':1', what: 'the file did not compile on its own: its elements are not recorded' })
      continue
    }
    const t = templateUses(source, file, meta)
    for (const [tag, uses] of Object.entries(t.elements)) (out.elements[tag] ??= []).push(...uses)
    out.unknown.push(...t.unknown)
  }
  // each remote as it is now: what the shell was built (and type-checked) against
  await Promise.all(
    Object.entries(fed.remotes).map(async ([name, url]) => {
      try {
        const r = await readBuild(String(url))
        const c = out.remotes[name]
        if (r.manifest.build) c.build = r.manifest.build
        if (r.manifest.contract) c.contract = r.manifest.contract
        if (r.manifest.facts) c.facts = r.manifest.facts
        c.offered = Object.keys(r.manifest.exposes)
        if (r.elements) c.elements = r.elements
      } catch {}
    }),
  )
  return out
}
