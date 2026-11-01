// The docs' code blocks (plugins/code.js): highlight.js, then Qat's concept colours and the lines.
import hljs from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import { describe, expect, test } from 'vitest'
import { bindings, colour } from '../plugins/code.js'

hljs.registerLanguage('javascript', javascript)
const SRC = `export default function Bill() {
  let tip = state(0)
  /* tip, in a
     comment */
  let total = derived(84 * (1 + tip / 100))
  effect(() => console.log(total, 'tip'))
  return <button on:click={() => (tip += 5)}>{total} ₼</button>
}
`
const run = (src = SRC) => colour(hljs.highlight(src, { language: 'javascript' }).value, src)

describe('code blocks', () => {
  test('the names a primitive declares, by concept', () => {
    expect(bindings(SRC)).toEqual({ tip: 'state', total: 'derived' })
    expect(bindings('const user = load<User>(() => api.me())\nlet n: number = signal(1)')).toEqual({ user: 'load', n: 'state' })
  })

  test('one numbered line each; a comment across lines is closed and opened again', () => {
    const { html, lines } = run()
    expect(lines).toBe(8)
    const ls = html.split('\n')
    expect(ls).toHaveLength(8)
    for (const l of ls) expect(l.startsWith('<span class="l">') && l.endsWith('</span>')).toBe(true)
    expect(ls[2]).toMatch(/<span class="hljs-comment">\/\* tip, in a<\/span><\/span>$/)
    expect(ls[3]).toMatch(/^<span class="l"><span class="hljs-comment"> {5}comment \*\/<\/span>/)
    // (the text, without the tags, is the source)
    expect(html.replace(/<[^>]+>/g, '').replace(/&gt;/g, '>').replace(/&lt;/g, '<')).toBe(SRC.trimEnd())
  })

  // (14: a resumed page compares an innerHTML with the browser's own serialization of it — a block
  // written another way, highlight.js's &#x27;, is set again and its nodes made again)
  test('a block is HTML as the browser writes it back: its quotes plain', () => {
    const { html } = run(`const a = 'tip', b = "it's"\n`)
    expect(html).not.toMatch(/&#x27;|&quot;/)
    expect(html).toContain(`'tip'`)
    expect(html).toContain(`"it's"`)
  })

  test('macro calls in their concept’s colour; the bound names wherever read, never in strings or comments', () => {
    const { html, names } = run()
    expect(names).toEqual({ tip: 'state', total: 'derived' })
    expect(html).toContain('<span class="q-call q-state">state</span>')
    expect(html).toContain('<span class="q-call q-derived">derived</span>')
    expect(html).toContain('<span class="q-call q-effect">effect</span>')
    const reads = (id) => html.match(new RegExp(`data-id="${id}"`, 'g'))?.length
    expect(reads('tip')).toBe(3) // declared, read in total, written by the click
    expect(reads('total')).toBe(3)
    expect(html).not.toMatch(/hljs-comment">[^<]*<span class="q-id/)
  })

  test('a call with type arguments: the `<` in highlight.js’s next token still makes it a call', () => {
    const { html } = run('let region = state<string | undefined>(undefined)\n')
    expect(html).toContain('<span class="q-call q-state">state</span>')
    expect(html).toContain('data-id="region"')
  })
})
