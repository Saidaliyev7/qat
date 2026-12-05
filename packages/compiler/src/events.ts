/**
 * The event layer at compile time (Phase 9b B3, additions §6.4 "Event layer"): the modifiers and
 * their literal parameters (`|debounce:300`, `|throttle:100`, `|key:Ctrl+K`, `|long:500`, `|threshold:4`), the
 * gestures (`on:outside`, `on:escape`, `on:enter`, `on:long`, `on:swipe:*`, `on:doubletap`,
 * `on:drag`), React's `onClick` names on elements, and the two handler lints. Everything is checked
 * here, from literals; the output calls `@qatjs/core/events` for what needs state at runtime and is a plain
 * test where a test is all it takes (D237).
 */
import type { Node } from './ast'
import { type FixSpec, type Phrase, phrase } from './diagnostics'

/** the modifiers without a parameter (Phase 2) */
// (`window`, D376: the listener is on the window while the element is mounted — `on:escape|window`,
// Escape wherever focus is; the handler still gets the element as its second argument)
export const PLAIN = new Set(['prevent', 'stop', 'self', 'once', 'capture', 'passive', 'window'])
/** the modifiers with one, and an example for a fix-it (an edit the developer sees, not a default) */
export const PARAM: Record<string, { what: string; example: string }> = {
  debounce: { what: 'the milliseconds after the last event', example: '300' },
  throttle: { what: 'the milliseconds between calls', example: '100' },
  key: { what: 'a key, with Ctrl, Shift, Alt or Meta before it', example: 'Enter' },
  long: { what: 'the milliseconds the pointer is held', example: '500' },
  threshold: { what: 'the pixels the pointer moves before the drag starts', example: '4' },
}
/** the gestures (`swipe:<direction>` as written in `.qx`; `.tsx` writes `swipe-<direction>`) */
export const GESTURES = new Set(['outside', 'escape', 'enter', 'long', 'doubletap', 'drag', 'swipe:left', 'swipe:right', 'swipe:up', 'swipe:down'])
/** what keyboard modifiers count for: 1 Ctrl, 2 Shift, 4 Alt, 8 Meta */
const MOD_BITS: Record<string, number> = { Ctrl: 1, Shift: 2, Alt: 4, Meta: 8 }

/** `KeyboardEvent.key`'s named values (UI Events, "key" values); a single character is a key too */
export const NAMED_KEYS = new Set([
  // modifiers and locks
  'Alt', 'AltGraph', 'CapsLock', 'Control', 'Fn', 'FnLock', 'Meta', 'NumLock', 'ScrollLock', 'Shift', 'Symbol', 'SymbolLock',
  // whitespace and navigation
  'Enter', 'Tab', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'End', 'Home', 'PageDown', 'PageUp',
  // editing
  'Backspace', 'Clear', 'Copy', 'CrSel', 'Cut', 'Delete', 'EraseEof', 'ExSel', 'Insert', 'Paste', 'Redo', 'Undo',
  // UI
  'Accept', 'Again', 'Attn', 'Cancel', 'ContextMenu', 'Escape', 'Execute', 'Find', 'Finish', 'Help', 'Pause', 'Play', 'Props', 'Select', 'ZoomIn', 'ZoomOut',
  // device and media
  'BrightnessDown', 'BrightnessUp', 'Eject', 'LogOff', 'Power', 'PowerOff', 'PrintScreen', 'Hibernate', 'Standby', 'WakeUp',
  'MediaPlayPause', 'MediaStop', 'MediaTrackNext', 'MediaTrackPrevious', 'AudioVolumeDown', 'AudioVolumeUp', 'AudioVolumeMute',
  'Dead', 'Unidentified', 'Process',
  ...Array.from({ length: 24 }, (_, i) => `F${i + 1}`),
  // (" " cannot be written in an attribute name)
  'Space',
])

/** React's event props on elements, as Qat's events (the name lowercased; `onDoubleClick` is dblclick) */
export const reactEvent = (name: string): string | null => (/^on[A-Z][a-zA-Z]*$/.test(name) ? (name === 'onDoubleClick' ? 'dblclick' : name.slice(2).toLowerCase()) : null)

export interface Key {
  /** what `e.key` is compared with: lowercased for a single character */
  key: string
  /** Ctrl 1, Shift 2, Alt 4, Meta 8 */
  mask: number
  /** as written, `Ctrl+K` */
  text: string
}

export interface Mods {
  plain: string[]
  debounce?: number
  throttle?: number
  long?: number
  /** on:drag: the pixels moved before it starts (0, the default: at once) */
  threshold?: number
  key?: Key
}

type Report = (code: string, at: { start: number; end: number }, args?: Record<string, string | Phrase>, fixes?: FixSpec[]) => void

/**
 * Parse and check an `on:` attribute's modifiers. `modsStart` is the offset of the first `|` (each
 * modifier's own range is reported). Returns null when one is wrong (each is reported).
 */
export function parseMods(mods: string[], modsStart: number, event: string, report: Report): Mods | null {
  const out: Mods = { plain: [] }
  let ok = true
  let at = modsStart
  for (let i = 0; i < mods.length; i++) {
    const m = mods[i]
    const range = { start: at, end: at + 1 + m.length }
    at = range.end
    const colon = m.indexOf(':')
    const name = colon < 0 ? m : m.slice(0, colon)
    const value = colon < 0 ? null : m.slice(colon + 1)
    if (PLAIN.has(name)) {
      if (value !== null) (ok = false), report('QX-MODIFIER-VALUE', range, { mod: m, why: phrase('|{name} takes no parameter', { name }) }, [{ message: `write |${name}`, edits: [{ start: range.start, end: range.end, text: '|' + name }] }])
      else out.plain.push(name)
      continue
    }
    const param = PARAM[name]
    if (!param) {
      ok = false
      // `|debounce|300`: the parameter written as a modifier of its own
      const prev = mods[i - 1]
      if (/^\d+$/.test(m) && prev && PARAM[prev] && !prev.includes(':'))
        report('QX-MODIFIER-VALUE', range, { mod: m, why: phrase('a parameter follows its modifier after a colon: |{prev}:{m}', { prev, m }) }, [{ message: `write |${prev}:${m}`, edits: [{ start: range.start - 1 - prev.length, end: range.end, text: `|${prev}:${m}` }] }])
      else report('QX-MODIFIER', range, { mod: m })
      continue
    }
    if (value === null || value === '') {
      ok = false
      report('QX-MODIFIER-PARAM', range, { mod: name, what: phrase(param.what), example: param.example }, [{ message: `write |${name}:${param.example}`, edits: [{ start: range.start, end: range.end, text: `|${name}:${param.example}` }] }])
      continue
    }
    if (name === 'key') {
      const k = parseKey(value)
      if ('phrase' in k) {
        ok = false
        report('QX-MODIFIER-VALUE', range, { mod: m, why: k })
      } else if (!/^key(down|up|press)$/.test(event)) {
        ok = false
        report('QX-MODIFIER-PLACE', range, { mod: m, event, hint: phrase(': a key is on:keydown or on:keyup') })
      } else out.key = k
      continue
    }
    if (name === 'threshold') {
      if (!/^(0|[1-9]\d*)$/.test(value)) (ok = false), report('QX-MODIFIER-VALUE', range, { mod: m, why: phrase('the pixels are a whole number, 0 or more') })
      else if (event !== 'drag') (ok = false), report('QX-MODIFIER-PLACE', range, { mod: m, event, hint: phrase(': a threshold is on:drag|threshold:{value}', { value }) })
      else out.threshold = Number(value)
      continue
    }
    if (!/^[1-9]\d*$/.test(value)) {
      ok = false
      report('QX-MODIFIER-VALUE', range, { mod: m, why: phrase('the milliseconds are a positive whole number') })
      continue
    }
    if (name === 'long' && event !== 'long') {
      ok = false
      report('QX-MODIFIER-PLACE', range, { mod: m, event, hint: phrase(': a held pointer is on:long|long:{value}', { value }) })
      continue
    }
    out[name as 'debounce' | 'throttle' | 'long'] = Number(value)
  }
  if (out.debounce !== undefined && out.throttle !== undefined) {
    ok = false
    report('QX-MODIFIER-CONFLICT', { start: modsStart, end: at })
  }
  return ok ? out : null
}

/** `Ctrl+Shift+K` → the key and its modifiers, or why it is not one */
export function parseKey(text: string): Key | Phrase {
  const parts = text.split('+')
  const last = parts.pop()!
  let mask = 0
  for (const p of parts) {
    const bit = MOD_BITS[p]
    if (!bit) return phrase('`{p}` is not a modifier: use Ctrl, Shift, Alt or Meta', { p })
    if (mask & bit) return phrase('`{p}` is written twice', { p })
    mask |= bit
  }
  if (!last) return phrase('the key is missing after the last +')
  if ([...last].length === 1) return { key: last.toLowerCase(), mask, text }
  if (!NAMED_KEYS.has(last)) return phrase('`{last}` is not a KeyboardEvent.key name (Enter, Escape, ArrowUp, F1, a single character, …)', { last })
  return { key: last === 'Space' ? ' ' : last, mask, text }
}

/** the test for one key on the event `e`, readable in the output: `e.key == 'Enter' && !e.ctrlKey && …` */
export function keyTest(k: Key, e = 'e'): string {
  const key = k.key.length === 1 && k.key !== ' ' ? `${e}.key.toLowerCase() == ${JSON.stringify(k.key)}` : `${e}.key == ${JSON.stringify(k.key)}`
  return [key, ...['ctrl', 'shift', 'alt', 'meta'].map((m, i) => (k.mask & (1 << i) ? '' : '!') + `${e}.${m}Key`)].join(' && ')
}

/** the test for a swipe's direction over `pointer`'s offsets `x`, `y` (more than 30 px, mostly along the axis) */
export const SWIPE: Record<string, string> = {
  left: 'x < -30 && x * x > y * y',
  right: 'x > 30 && x * x > y * y',
  up: 'y < -30 && y * y > x * x',
  down: 'y > 30 && y * y > x * x',
}

/** `on:debounce-click`: a modifier written into the event name — the fix-it is the modifier form */
export function modifierInName(event: string): { fixed: string } | null {
  const m = /^(debounce|throttle|key|long)[-_:](.+)$/.exec(event)
  if (!m || !m[2] || GESTURES.has(event)) return null
  return { fixed: `on:${m[2]}|${m[1]}:${PARAM[m[1]].example}` }
}

/**
 * The two lints (no defaults: the framework never debounces or throttles silently):
 *   QX-EVENT-UNDEBOUNCED — an `on:input`/`on:keyup` handler that calls `load`/`fetch`, reloads a
 *     load, or writes a state some `load` reads, without `|debounce`;
 *   QX-EVENT-UNTHROTTLED — an `on:scroll`/`on:resize`/`on:pointermove` handler that measures layout
 *     or writes more than one signal, without `|throttle` (or `|debounce`).
 * `facts` answers from the file's scope: whether a name is a state, a load, or read by a load.
 */
export interface HandlerFacts {
  isState(id: Node): boolean
  isLoad(id: Node): boolean
  readByLoad(id: Node): boolean
  /** the binding a name refers to (to count distinct signals) */
  bindingOf(id: Node): unknown
}

const LAYOUT_READS = new Set(['offsetWidth', 'offsetHeight', 'offsetTop', 'offsetLeft', 'clientWidth', 'clientHeight', 'clientTop', 'clientLeft', 'scrollWidth', 'scrollHeight', 'scrollTop', 'scrollLeft', 'scrollX', 'scrollY', 'innerWidth', 'innerHeight', 'pageXOffset', 'pageYOffset'])
const LAYOUT_CALLS = new Set(['getBoundingClientRect', 'getClientRects', 'getComputedStyle', 'elementFromPoint', 'elementsFromPoint'])

export function handlerLint(event: string, body: Node, mods: Mods, facts: HandlerFacts, walk: (n: Node, f: (n: Node, parent: Node | null) => void) => void): 'QX-EVENT-UNDEBOUNCED' | 'QX-EVENT-UNTHROTTLED' | null {
  const typing = event === 'input' || event === 'keyup'
  const continuous = event === 'scroll' || event === 'resize' || event === 'pointermove'
  if ((!typing || mods.debounce !== undefined || mods.throttle !== undefined) && (!continuous || mods.throttle !== undefined || mods.debounce !== undefined)) return null
  let loads = false
  let layout = false
  const written = new Set<unknown>()
  walk(body, (n, parent) => {
    if (n.type === 'CallExpression') {
      const c = n.callee
      if (c.type === 'Identifier' && (c.name === 'fetch' || c.name === 'load')) loads = true
      if (c.type === 'MemberExpression' && !c.computed && c.property.name === 'reload' && c.object.type === 'Identifier' && facts.isLoad(c.object)) loads = true
      const callee = c.type === 'MemberExpression' && !c.computed ? c.property.name : c.type === 'Identifier' ? c.name : null
      if (callee && LAYOUT_CALLS.has(callee)) layout = true
    }
    if (n.type === 'MemberExpression' && !n.computed && LAYOUT_READS.has(n.property.name) && !(parent?.type === 'AssignmentExpression' && parent.left === n)) layout = true
    if (n.type === 'Identifier' && (LAYOUT_READS.has(n.name) && n.name.startsWith('scroll')) && parent?.type !== 'MemberExpression') layout = true
    const target = n.type === 'AssignmentExpression' ? n.left : n.type === 'UpdateExpression' ? n.argument : null
    if (target?.type === 'Identifier' && facts.isState(target)) {
      written.add(facts.bindingOf(target))
      if (facts.readByLoad(target)) loads = true
    }
  })
  if (typing && loads) return 'QX-EVENT-UNDEBOUNCED'
  if (continuous && (layout || written.size > 1)) return 'QX-EVENT-UNTHROTTLED'
  return null
}
