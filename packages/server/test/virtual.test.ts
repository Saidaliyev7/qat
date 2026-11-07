// @vitest-environment happy-dom
// Phase 11a A1 (3), D293: a virtual's first window rendered on the server — its rows, with their
// offsets, and the total size, so the page's first paint and a crawler get real rows — and resume
// claims every one of those nodes; the rest virtualizes in the browser.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TEMPLATE, build, nodes, resume, serverRender, tick } from './harness'

afterEach(() => (document.body.innerHTML = ''))
const virtualJs = transformSync(readFileSync(join(process.cwd(), 'packages/ui/components/virtual/virtual.ts'), 'utf8'), { loader: 'ts', format: 'esm' }).code
const files = {
  'a.qx': `import { virtual } from './virtual.js'
export default function A() {
  let rows = state(Array.from({ length: 100000 }, (_, i) => ({ id: i, name: 'row ' + i })))
  const v = virtual(rows, { size: 32, overscan: 0, view: 15 * 32 })
  let scroller
  mount(() => v.attach(scroller))
  return (
    <div ref={scroller} class="scroller" role="grid" aria-rowcount={rows.length}>
      <div class="body" style:height={v.total + 'px'}>
        {for (const [i, row] of entries(v))}
          <div class="row" role="row" aria-rowindex={i + 1}>{row.name}</div>
        {/for}
      </div>
    </div>
  )
}`,
  'virtual.js': virtualJs,
}

describe('virtual on the server', () => {
  it('the first window is in the HTML, with the whole count; with @qatjs/server/styles its offsets and size too', async () => {
    vi.resetModules()
    await import('@qatjs/server/styles')
    const server = await import('@qatjs/server')
    const app = (await import(/* @vite-ignore */ build(files).server)).default
    const html = await (await server.createHandler({ app, template: TEMPLATE, mode: 'server' } as any)(new Request('http://localhost/'))).text()
    const rows = [...html.matchAll(/<div class="row"[^>]*>(?:<!--[^>]*-->)?row (\d+)<\/div>/g)].map((m) => Number(m[1]))
    expect(rows).toEqual([...Array(15).keys()])
    expect(html).toContain('aria-rowcount="100000"')
    expect(html).toMatch(/aria-rowindex="15"[^>]*>(<!--[^>]*-->)?row 14/)
    // (the per-page stylesheet: the body's size, each row's place)
    expect(html).toContain('height:3200000px')
    expect(html).toContain('transform:translateY(448px)')
    expect(html).toContain('position:absolute')
  })
  it('resume claims every server node of the window', async () => {
    const f = build(files)
    const { html } = await serverRender(f.server)
    let before: Node[] = []
    const r = await resume(html, f.client, () => (before = nodes(document.getElementById('app')!)))
    await tick(20)
    const made = nodes(r.root).filter((n) => !before.includes(n) && !(n.nodeType === 3 && !n.textContent))
    expect(made).toEqual([])
    expect(document.querySelectorAll('.row').length).toBe(15)
  })
})
