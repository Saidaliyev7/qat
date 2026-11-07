// @vitest-environment happy-dom
// `@qatjs/server/styles` (9b B5, D248): a server-rendered page carries its `style:` values as one
// stylesheet of `[data-qs="n"]:not([style])` rules; resuming sets the styles through the CSSOM, and
// the rules stop matching by themselves. A page without `style:` values is byte-identical.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TEMPLATE, build, nodes, resume, tick } from './harness'

afterEach(() => (document.body.innerHTML = ''))

/** render on the server, with `@qatjs/server/styles` loaded (or not) */
async function render(entry: string, styles = true) {
  vi.resetModules()
  if (styles) await import('@qatjs/server/styles')
  const server = await import('@qatjs/server')
  const app = (await import(/* @vite-ignore */ entry)).default
  const res = await server.createHandler({ app, template: TEMPLATE, mode: 'server' } as any)(new Request('http://localhost/'))
  return res.text()
}

const WEEK = {
  'a.qx': `export default function A() {
  let start = state(9)
  let span = state(1.5)
  return <div class="col"><button class="ev" style:top={start * 48 + 'px'} style:height={span * 48 + 'px'}>Briefing</button><span class="plain">no style</span></div>
}`,
}

describe('@qatjs/server/styles', () => {
  it('each element with style: values gets data-qs and one rule, in one <style> with the nonce placeholder', async () => {
    const html = await render(build(WEEK).server)
    expect(html).toContain('<button class="ev" data-qs="1">')
    expect(html).toContain('<style data-qat-css="qs" nonce="__QAT_CSP_NONCE__">[data-qs="1"]:not([style]){top:432px;height:72px}</style>')
    expect(html).not.toContain('style="')
    expect(html.match(/<\w+[^>]* data-qs="/g)).toHaveLength(1)
  })

  it('a page without style: values is byte for byte what it was without the module', async () => {
    const files = { 'a.qx': `export default function A() { let n = state(2); return <p class:on={n > 1}>{n} items</p> }` }
    const f = build(files)
    expect(await render(f.server, true)).toBe(await render(f.server, false))
  })

  it('resumed: the same nodes, their styles set through the CSSOM, the rules no longer matching', async () => {
    const f = build(WEEK)
    const html = await render(f.server)
    let before: Node[] = []
    const r = await resume(html, f.client, () => (before = nodes(document.getElementById('app')!)))
    await tick(20)
    const ev = r.root.querySelector('.ev') as HTMLElement
    expect(before).toContain(ev)
    expect([ev.style.top, ev.style.height]).toEqual(['432px', '72px'])
    expect(r.root.querySelector('[data-qs="1"]:not([style])')).toBe(null)
  })

  it('a value that could leave its declaration is left to the browser', async () => {
    const files = { 'a.qx': `export default function A() { let c = state('red;}body{display:none'); return <p style:color={c} style:width={'10px'}>x</p> }` }
    const html = await render(build(files).server)
    expect(html).toContain('{width:10px}')
    expect(html).not.toContain('display:none')
  })

  it('runs beside another ext.done (progressive forms), whichever is set first', async () => {
    vi.resetModules()
    await import('@qatjs/server/styles')
    const { ext } = await import('../src/context')
    const ran: string[] = []
    ext.done = () => ran.push('form')
    ext.done!({ css: new Map() } as any)
    expect(ran).toEqual(['form'])
  })

  it('withStyles: the rules linked from /__qat/qs/<rules>.css, which it answers; nothing inline', async () => {
    vi.resetModules()
    const { withStyles } = await import('@qatjs/server/styles')
    const server = await import('@qatjs/server')
    const app = (await import(/* @vite-ignore */ build(WEEK).server)).default
    const handler = withStyles(server.createHandler({ app, template: TEMPLATE, mode: 'server' } as any), { base: '/' })
    const html = await (await handler(new Request('http://localhost/'))).text()
    expect(html).not.toContain('<style')
    const href = /<link rel="stylesheet" href="(\/__qat\/qs\/[\w-]+\.css)">/.exec(html)![1]
    const css = await handler(new Request('http://localhost' + href))
    expect(css.headers.get('content-type')).toContain('text/css')
    expect(await css.text()).toBe('[data-qs="1"]:not([style]){top:432px;height:72px}')
    // (only rules of that one shape: anything else is not answered)
    const evil = btoa('body{background:red}').replace(/=+$/, '')
    expect((await handler(new Request('http://localhost/__qat/qs/' + evil + '.css'))).status).toBe(404)
    const beacon = btoa('[data-qs="1"]:not([style]){background:url(https://x.example/)}').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    expect((await handler(new Request('http://localhost/__qat/qs/' + beacon + '.css'))).status).toBe(404)
  })

  it('withStyles: a page without style: values passes through unchanged', async () => {
    vi.resetModules()
    const { withStyles } = await import('@qatjs/server/styles')
    const server = await import('@qatjs/server')
    const app = (await import(/* @vite-ignore */ build({ 'a.qx': `export default function A() { return <p>plain</p> }` }).server)).default
    const plain = server.createHandler({ app, template: TEMPLATE, mode: 'server' } as any)
    const wrapped = withStyles(plain)
    expect(await (await wrapped(new Request('http://localhost/'))).text()).toBe(await (await plain(new Request('http://localhost/'))).text())
  })
})
