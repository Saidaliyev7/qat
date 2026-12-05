/**
 * Completion of what is Qat's own in a `.qx` file (D345) — TypeScript's service, over the shadow
 * TSX, knows none of it: the event after `on:`, a modifier after `|`, a `bind:` target, a
 * `transition:`, a block after `{` and what closes or continues the open one after `{/`, a route
 * in `href="…"`. A pure function of the text before the cursor: the server gives it the routes.
 */
import type { CompletionItem } from '@volar/language-server'

const EVENTS = [
  'click', 'dblclick', 'input', 'change', 'submit', 'reset', 'keydown', 'keyup', 'focus', 'blur', 'focusin', 'focusout',
  'pointerdown', 'pointerup', 'pointermove', 'pointerenter', 'pointerleave', 'pointercancel', 'mouseenter', 'mouseleave', 'mouseover', 'mouseout',
  'contextmenu', 'wheel', 'scroll', 'touchstart', 'touchmove', 'touchend', 'dragstart', 'dragover', 'dragend', 'drop', 'paste', 'copy', 'cut',
  'load', 'error', 'toggle', 'animationend', 'transitionend',
]
/** the event layer's own (docs/events.md) */
const GESTURES: [string, string][] = [
  ['escape', 'the Escape key'],
  ['enter', 'the Enter key'],
  ['outside', 'a press outside the element'],
  ['long', 'a held pointer (|long:<ms>, 500 by default)'],
  ['doubletap', 'two taps'],
  ['drag', 'a drag: { dx, dy, phase, event }'],
  ['swipe:left', 'a swipe to the left'],
  ['swipe:right', 'a swipe to the right'],
  ['swipe:up', 'a swipe up'],
  ['swipe:down', 'a swipe down'],
  ['*', 'forward every handler the component received: on:*={props}'],
]
const MODIFIERS: [string, string, string?][] = [
  ['prevent', 'event.preventDefault()'],
  ['stop', 'event.stopPropagation()'],
  ['self', 'only when the element itself is the target'],
  ['once', 'the first time only'],
  ['capture', 'in the capture phase'],
  ['passive', 'a passive listener'],
  ['window', 'on the window while the element is mounted: on:escape|window'],
  ['debounce', 'after a pause of <ms>', 'debounce:${1:300}'],
  ['throttle', 'at most every <ms>', 'throttle:${1:100}'],
  ['key', 'only for a key or a combination: key:Enter, key:Ctrl+s', 'key:${1:Enter}'],
  ['long', 'the hold of on:long, in ms', 'long:${1:500}'],
]
const BINDS: [string, string][] = [
  ['value', 'an <input>, <textarea> or <select>, or a component’s `value`'],
  ['checked', 'a checkbox'],
  ['group', 'radios, or checkboxes into an array'],
  ['files', 'an <input type="file">'],
]

/** an attribute's value: a string, or braces two levels deep (an arrow function's body, an object) */
const VALUE = String.raw`(?:"[^"]*"|'[^']*'|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})`
/** the cursor is where an attribute's name is written in an opening tag: [1] what is written of it */
const IN_TAG = new RegExp(String.raw`<[A-Za-z][\w.:-]*(?:\s+[^\s"'{}<>=/]+(?:=${VALUE})?)*\s+([^\s"'{}<>=/]*)$`)

export interface Open {
  kind: 'if' | 'for' | 'switch' | 'try'
}

/** the blocks open at the end of `before`, outermost first */
export function openBlocks(before: string): Open[] {
  const stack: Open[] = []
  for (const m of before.matchAll(/\{(if|for|switch)\s*\(|\{(try)\}|\{\/(if|for|switch|try)\}/g)) {
    if (m[3]) {
      const i = stack.map((b) => b.kind).lastIndexOf(m[3] as Open['kind'])
      if (i >= 0) stack.length = i
    } else stack.push({ kind: (m[1] ?? m[2]) as Open['kind'] })
  }
  return stack
}

/**
 * What Qat offers at the end of `before` (`after`: the text that follows the cursor), or null where
 * it has nothing of its own — there TypeScript's completions stand. `replace` is how many
 * characters before the cursor each item replaces; `alone`: nothing else can stand there (after
 * `{` a block or an expression can: `{i` may become `{if (…)}` or `{items}`).
 */
export function qatCompletions(before: string, after: string, routes: () => string[] = () => []): { items: CompletionItem[]; replace: number; alone: boolean } | null {
  if (before.lastIndexOf('<style') > before.lastIndexOf('</style>')) return null
  const item = (label: string, detail: string, insert = label, kind = 14): CompletionItem => ({ label, detail, kind: kind as CompletionItem['kind'], insertText: insert, insertTextFormat: insert.includes('$') ? 2 : 1, sortText: '\u0000' + label })
  // a route in href="…"
  const href = /\bhref=(["'])(\/[^"'{}]*)?$/.exec(before)
  if (href) {
    const all = [...new Set(routes())].filter((r) => !r.includes('*'))
    return all.length ? { items: all.map((r) => item(r, 'route', ((n) => r.replace(/:(\w+)/g, (_, p) => '${' + ++n + ':' + p + '}'))(0), 17)), replace: href[2]?.length ?? 0, alone: true } : null
  }
  const name = IN_TAG.exec(before)?.[1]
  if (name !== undefined) {
    const mods = /^on:[^|]+\|(?:[^|]*\|)*([\w]*)$/.exec(name)
    if (mods) return { items: MODIFIERS.map(([m, d, snippet]) => item(m, d, snippet ?? m)), replace: mods[1].length, alone: true }
    const on = /^on:([\w:*-]*)$/.exec(name)
    if (on) return { items: [...EVENTS.map((e) => item(e, 'event', e, 23)), ...GESTURES.map(([g, d]) => item(g, d, g, 23))], replace: on[1].length, alone: true }
    const bind = /^bind:(\w*)$/.exec(name)
    if (bind) return { items: BINDS.map(([b, d]) => item(b, d, b, 10)), replace: bind[1].length, alone: true }
    const tr = /^transition:(\w*)$/.exec(name)
    if (tr) return { items: [item('fade', 'opacity, on enter and leave'), item('slide', 'height, on enter and leave')], replace: tr[1].length, alone: true }
    return null
  }
  // a block: `{` where a child stands (after a tag, a block or an expression), then letters or `/`
  const block = /(^|[>}])\s*\{(\/?)([a-z ]*)$/.exec(before)
  if (!block) return null
  const close = after.startsWith('}') ? '' : '}'
  const open = openBlocks(before.slice(0, block.index + block[1].length))
  const inner = open[open.length - 1]?.kind
  const typed = block[2] + block[3]
  const items: CompletionItem[] = []
  if (block[2]) {
    // (innermost first: the one to close)
    for (const b of [...open].reverse()) items.push(item('/' + b.kind, `closes {${b.kind}}`, '/' + b.kind + close))
  } else {
    if (inner === 'if') items.push(item('else', 'the other branch of {if}', 'else' + close), item('else if', 'another condition of {if}', 'else if (${1:condition})' + close))
    if (inner === 'switch') items.push(item('case', 'a value of {switch}', 'case ${1:value}' + close), item('default', 'any other value of {switch}', 'default' + close))
    if (inner === 'try') items.push(item('catch', 'what {try} shows when its content throws', 'catch (${1:err})' + close))
    items.push(
      item('if', 'a block: its content while the condition holds', 'if (${1:condition})}\n\t$0\n{/if' + close),
      item('for', 'a block: its content for each item (key the row)', 'for (const ${1:item} of ${2:items})}\n\t$0\n{/for' + close),
      item('switch', 'a block: the case of a value', 'switch (${1:value})}\n\t{case ${2:a}}\n\t\t$0\n{/switch' + close),
      item('try', 'an error boundary', 'try}\n\t$0\n{catch (${1:err})}\n\t\n{/try' + close),
    )
  }
  const shown = items.filter((i) => i.label.startsWith(typed.trimEnd()) || !typed)
  return shown.length ? { items: shown, replace: typed.length, alone: !!block[2] } : null
}
