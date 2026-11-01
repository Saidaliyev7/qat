// A code block as the design's `Code` draws it, at build time: highlight.js's classes, then Qat's own
// colours on top — each macro call (state, derived, load, effect…) in its concept's colour, and every
// name a `state`/`derived`/`load` declares, wherever the code reads it, in the same colour with a
// dotted underline and `data-id` (src/code.js highlights a name's reads on hover). Lines are wrapped
// one `<span class="l">` each, numbered by a CSS counter (never copied with the text).

/** the macros and primitives, by the concept whose colour they take */
const CALLS = {
  state: 'state', signal: 'state', shallow: 'state', store: 'state',
  derived: 'derived', computed: 'derived',
  load: 'load', createLoad: 'load',
  effect: 'effect', watch: 'effect', mount: 'effect', unmount: 'effect', onMount: 'effect', onCleanup: 'effect',
}
/** what each concept is called in the bar */
export const CONCEPTS = { state: 'state', derived: 'derived', load: 'load', effect: 'an effect' }

/** the names a source declares with a reactive primitive: `let tip = state(0)` → { tip: 'state' } */
export function bindings(source) {
  const out = {}
  for (const m of source.matchAll(/\b(?:let|const)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(state|signal|shallow|derived|computed|load|createLoad|store)\s*[<(]/g)) out[m[1]] = CALLS[m[2]]
  return out
}

const OPAQUE = /\bhljs-(string|comment|regexp|quote|doctag)\b/
const word = (concept, id) => (id ? `<span class="q-id q-${concept}" data-id="${id}">${id}</span>` : '')

/** colours one run of text outside every tag: macro calls and the bound names (`after`: the text that follows the run) */
function words(text, names, after = '') {
  return text.replace(/[A-Za-z_$][\w$]*/g, (w, at) => {
    const call = CALLS[w] && /^\s*(?:[<(]|&lt;)/.test(text.slice(at + w.length) + after) && text[at - 1] !== '.'
    if (call) return `<span class="q-call q-${CALLS[w]}">${w}</span>`
    if (Object.hasOwn(names, w) && text[at - 1] !== '.') return word(names[w], w)
    return w
  })
}

/**
 * highlight.js's HTML for `source`, coloured and split into lines.
 * @returns {{ html: string, lines: number, names: Record<string, string> }}
 */
export function colour(html, source, { reactive = true } = {}) {
  const names = reactive ? bindings(source) : {}
  const out = []
  /** the hljs spans open at this point: [tag, opaque] */
  const open = []
  let line = '<span class="l">'
  const parts = html.split(/(<[^>]+>)/)
  parts.forEach((part, k) => {
    if (!part) return
    if (part.startsWith('</')) {
      open.pop()
      line += part
      return
    }
    if (part.startsWith('<')) {
      open.push([part, OPAQUE.test(part)])
      line += part
      return
    }
    // (the next characters of text, past any tags: a call's `(` or `<` can be the next token's)
    const after = parts.slice(k + 1, k + 6).filter((x) => !x.startsWith('<')).join('').replace(/&lt;/g, '<').slice(0, 2)
    const opaque = open.some(([, o]) => o)
    const pieces = part.split('\n')
    pieces.forEach((text, i) => {
      if (i > 0) {
        // (a span left open across the line break is closed here and opened again on the next line)
        out.push(line + '</span>'.repeat(open.length) + '</span>')
        line = '<span class="l">' + open.map(([t]) => t).join('')
      }
      line += !reactive || opaque ? text : words(text, names, i === pieces.length - 1 ? after : '')
    })
  })
  if (line !== '<span class="l">' || !out.length) out.push(line + '</span>')
  // (a trailing newline leaves an empty last line: drop it)
  if (/^<span class="l">(<[^>]+>)*<\/span>$/.test(out.at(-1)) && out.length > 1) out.pop()
  // a call highlight.js already wrapped (`hljs-title function_` around `state`): the concept's class instead
  const joined = out.join('\n').replace(/<span class="hljs-title function_">([A-Za-z_$][\w$]*)<\/span>/g, (m, w) => (CALLS[w] ? `<span class="q-call q-${CALLS[w]}">${w}</span>` : m))
  // (quotes as the browser writes them back: a resumed page compares an innerHTML with the DOM's own
  // serialization, and highlight.js's &#x27; and &quot; made three of the home page's panels again —
  // its attributes are class names, which hold neither, 14)
  return { html: joined.replaceAll('&#x27;', "'").replaceAll('&quot;', '"'), lines: out.length, names }
}
