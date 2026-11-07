// @vitest-environment happy-dom
// What carries into server rendering (additions §6.2.0), one test each: <Head> into <head>,
// {try}{catch} rendered on the server with `retry` in the browser (a streamed load filled as its
// chunk arrives: stream-resume.test.ts), Declarative Shadow DOM for define(…, { shadow: true }). (redirect/notFound and the
// layout chain's parallel loads: router.test.ts.)
import { afterEach, describe, expect, it } from 'vitest'
import { build, nodes, resume, serverRender, tick } from './harness'

afterEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  delete (globalThis as any).__fail
})

describe('carried into SSR', () => {
  it('<Head>: the deepest wins, written into <head>, and the browser takes it over', async () => {
    const f = build({
      'a.qx': `import { Head } from '@qatjs/head'\nimport Inner from './inner.qx'\nexport default function A() { return <div><Head><title>Shop</title><meta name="description" content="outer" /></Head><Inner /></div> }`,
      'inner.qx': `import { Head } from '@qatjs/head'\nexport default function Inner() { let name = state('Kettle'); return <p><Head><title>{name} · Shop</title></Head>{name}</p> }`,
    })
    const { html } = await serverRender(f.server)
    const head = /<head>([\s\S]*)<\/head>/.exec(html)![1]
    expect(head.match(/<title/g)!.length).toBe(1)
    expect(head).toContain('<title data-qat-head>Kettle · Shop</title>')
    expect(head).toContain('<meta name="description" content="outer" data-qat-head>')
    expect(html).not.toContain('<title>Test</title>') // the template's own, replaced
    const { root } = await resume(html, f.client)
    await tick(10)
    expect(document.title).toBe('Kettle · Shop')
    expect(document.head.querySelectorAll('title').length).toBe(1)
    expect(document.head.querySelector('meta[name=description]')!.getAttribute('content')).toBe('outer')
    expect(root.querySelector('p')!.textContent).toBe('Kettle')
  })

  it('<Head> with {if} and {switch} inside: the chosen elements on the server and in the browser (Phase 12 A5, D308)', async () => {
    const f = build({
      'a.qx': `import { Head } from '@qatjs/head'
      export default function A() {
        const slug = globalThis.__slug ?? 'README', kind = globalThis.__kind ?? 'doc'
        return <div><Head>
          <title>Docs</title>
          {if (slug === 'README')}<link rel="canonical" href="/docs" />{else}<link rel="canonical" href={'/' + slug} />{/if}
          {switch (kind)}{case 'doc'}<meta name="kind" content="doc" />{default}<meta name="kind" content="other" />{/switch}
        </Head><p>body</p></div>
      }`,
    })
    const { html } = await serverRender(f.server)
    const head = /<head>([\s\S]*)<\/head>/.exec(html)![1]
    expect(head).toContain('<link rel="canonical" href="/docs" data-qat-head>')
    expect(head).toContain('<meta name="kind" content="doc" data-qat-head>')
    expect(head.match(/canonical/g)!.length).toBe(1)
    await resume(html, f.client)
    await tick(10)
    expect(document.head.querySelectorAll('link[rel=canonical]').length).toBe(1)
    expect(document.head.querySelector('link[rel=canonical]')!.getAttribute('href')).toBe('/docs')
    expect(document.head.querySelector('meta[name=kind]')!.getAttribute('content')).toBe('doc')
  })

  it('{try}{catch}: the catch branch on the server, retry in the browser', async () => {
    const f = build({
      'a.qx': `export default function A() {
        return <div>{try}<Risky />{catch (e, retry)}<p class="err">{e.message}</p><button on:click={() => ((globalThis.__fail = false), retry())}>retry</button>{/try}</div>
      }
      function Risky() { if (globalThis.__fail !== false) throw new Error('down'); return <p class="ok">up</p> }`,
    })
    const { html } = await serverRender(f.server)
    expect(html).toContain('<p class="err"><!--,-->down</p>')
    let before: Node[] = []
    const { root } = await resume(html, f.client, () => (before = nodes(document.getElementById('app')!)))
    expect(nodes(root).filter((n) => !before.includes(n))).toEqual([])
    ;(root.querySelector('button') as HTMLElement).click()
    expect(root.querySelector('.ok')!.textContent).toBe('up')
    expect(root.querySelector('.err')).toBeNull()
  })

  it('define(…, { shadow: true }): Declarative Shadow DOM on the server, claimed on upgrade', async () => {
    const f = build({
      'a.qx': `import Card from './card.qx'\ndefine('user-card', Card, { shadow: true })\nexport default function A() { return <main><user-card name="Ada"></user-card></main> }`,
      'card.qx': `export default function Card({ name }) { let n = state(0); return <button on:click={() => n++}>{name} {n}</button> }`,
    })
    const { html } = await serverRender(f.server)
    expect(html).toContain('<user-card name="Ada"><template shadowrootmode="open"><!--[--><button>')
    expect(html).toContain('<!--,-->Ada')
    // (claimed on upgrade in Chrome: e2e/dsd.spec.js in examples/router-cases; happy-dom runs a custom
    // element's connectedCallback before its attributes are set, unlike the upgrade algorithm)
  })
})
