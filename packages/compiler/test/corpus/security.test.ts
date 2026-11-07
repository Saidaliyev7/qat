// @vitest-environment happy-dom
// Security review (main §12 Phase 6, D135): every binder treats data as data — text as text,
// attributes as attribute values — so markup in data never becomes elements or handlers;
// `innerHTML={…}` is the one HTML path (QX-HTML marks it); URL attributes refuse script URLs.
import { afterEach, describe, expect, it } from 'vitest'
import { app, codes } from '../harness'

const g = globalThis as any
const EVIL = `"><img src=x onerror="globalThis.__pwned=1"><script>globalThis.__pwned=2</script>' onmouseover='globalThis.__pwned=3`
afterEach(() => {
  document.body.innerHTML = ''
  delete g.__pwned
})
/** no element came from the data, nothing ran */
const clean = (host: HTMLElement) => {
  expect(host.querySelectorAll('img[onerror], script, [onmouseover]').length).toBe(0)
  expect(g.__pwned).toBeUndefined()
}

describe('every binder escapes: markup in data stays text or an attribute value', () => {
  it('text children, in elements, fragments, blocks and lists', async () => {
    const a = await app(`export default function A({ v }: { v: string }) {
  let items = state([v, v])
  return <div>
    <p class="t">{v}</p>
    {v}
    {if (v)}<b>{v}</b>{/if}
    {for (const x of items)}<i>{x}</i>{/for}
    <textarea>{v}</textarea>
    <span>{\`\${v}!\`}</span>
  </div>
}`, { v: EVIL })
    clean(a.host)
    expect(a.q('.t').textContent).toBe(EVIL)
    expect(a.all('i').map((e) => e.textContent)).toEqual([EVIL, EVIL])
    expect((a.q('textarea') as HTMLTextAreaElement).value).toBe(EVIL)
  })

  it('attributes and properties: title, class, class:, data-, aria-, style, style:, value, a child’s props', async () => {
    const a = await app({
      'case.qx': `import Child from './child.qx'
export default function A({ v }: { v: string }) {
  return <div>
    <p id="p" title={v} class={v} class:on={v} data-x={v} aria-label={v} style={'color: ' + v} style:width={v}>x</p>
    <input id="i" value={v} />
    <Child label={v} />
  </div>
}`,
      'child.qx': 'export default function Child({ label }: { label: string }) {\n  return <em title={label}>{label}</em>\n}\n',
    }, { v: EVIL })
    clean(a.host)
    const p = a.q('#p')
    expect([p.title, p.getAttribute('data-x'), p.getAttribute('aria-label')]).toEqual([EVIL, EVIL, EVIL])
    expect((a.q('#i') as HTMLInputElement).value).toBe(EVIL)
    expect([a.q('em').title, a.q('em').textContent]).toEqual([EVIL, EVIL])
  })

  it('bind:value and textContent write values, never markup', async () => {
    const a = await app(`export default function A({ v }: { v: string }) {
  let s = state(v)
  return <div><input bind:value={s} /><p textContent={s}></p></div>
}`, { v: EVIL })
    clean(a.host)
    expect(a.q('p').textContent).toBe(EVIL)
  })
})

describe('innerHTML is the one HTML path, and it says so', () => {
  it('a dynamic innerHTML is a QX-HTML warning (a static one is the author’s markup)', () => {
    expect(codes('export default function A({ h }: { h: string }) {\n  return <div innerHTML={h} />\n}\n')).toEqual(['QX-HTML'])
    // (markup the author trusts says so where it is inserted: 9c A2)
    expect(codes('export default function A({ h }: { h: string }) {\n  return (\n    <main>\n      {/* qat-ignore QX-HTML — our own Markdown, rendered at build */}\n      <div innerHTML={h} />\n    </main>\n  )\n}\n')).toEqual([])
    expect(codes('export default function A() {\n  return <div innerHTML={"<b>ok</b>"} />\n}\n')).toEqual([])
  })
  it('an iframe’s srcdoc from data is a document from markup: the same QX-HTML warning (14 D, docs audit)', () => {
    expect(codes('export default function A({ h }: { h: string }) {\n  return <iframe srcdoc={h} />\n}\n')).toEqual(['QX-HTML'])
    expect(codes('export default function A() {\n  return <iframe srcdoc="<p>ok</p>" />\n}\n')).toEqual([])
  })
  it('it does insert markup (that is what it is for)', async () => {
    const a = await app('export default function A({ h }: { h: string }) {\n  return <div class="h" innerHTML={h} />\n}\n', { h: '<b>bold</b>' })
    expect(a.q('.h b')?.textContent).toBe('bold')
  })
})

describe('URL attributes refuse javascript: (and vbscript:) from data', () => {
  const urls = ['javascript:globalThis.__pwned=1', 'JaVaScRiPt:alert(1)', '  javascript:alert(1)', 'java\tscript:alert(1)', 'java\nscript:alert(1)', '\u0001javascript:alert(1)', 'vbscript:msgbox(1)']
  it('href, src, action, formaction, poster, cite, xlink:href: each becomes about:blank#blocked', async () => {
    for (const u of urls) {
      const a = await app(`export default function A({ u }: { u: string }) {
  return <div>
    <a href={u}>a</a><img src={u} alt="" /><form action={u}><button formaction={u}>b</button></form><video poster={u}></video><q cite={u}>q</q>
    <svg><a xlink:href={u}><text>t</text></a></svg>
  </div>
}`, { u })
      for (const [sel, attr] of [['a', 'href'], ['img', 'src'], ['form', 'action'], ['button', 'formaction'], ['video', 'poster'], ['q', 'cite']])
        expect(a.q(sel).getAttribute(attr), `${sel} ${attr} ${JSON.stringify(u)}`).toBe('about:blank#blocked')
      a.dispose()
    }
  })
  it('an <object>’s data too (14 D, docs audit); another element’s `data` prop is its own', async () => {
    for (const u of urls) {
      const a = await app(`export default function A({ u }: { u: string }) {\n  return <object data={u}></object>\n}`, { u })
      expect(a.q('object').getAttribute('data'), JSON.stringify(u)).toBe('about:blank#blocked')
      a.dispose()
    }
    const ok = await app('export default function A({ u }: { u: string }) {\n  return <object data={u}></object>\n}\n', { u: '/files/a.pdf' })
    expect(ok.q('object').getAttribute('data')).toBe('/files/a.pdf')
  })
  it('ordinary URLs pass unchanged, and a static URL is the author’s own', async () => {
    for (const u of ['/products/1', 'https://example.com/a?b#c', 'mailto:a@b.c', 'tel:+1', '#top', 'data:image/png;base64,AAAA', null]) {
      const a = await app('export default function A({ u }: { u: string | null }) {\n  return <a href={u}>a</a>\n}\n', { u })
      expect(a.q('a').getAttribute('href')).toBe(u)
      a.dispose()
    }
  })
})
