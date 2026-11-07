// @vitest-environment happy-dom
// @qatjs/core/sync on a server-rendered route (Phase 12 B1, D312): the server's shared() mirrors the relay,
// withSync seeds the page with the room's log and keeps it out of shared caches, and the browser,
// starting from the seed, resumes the server's nodes — none is made again.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { relay, withSync } from '../../sync-server/src/index'
import { TEMPLATE, build, nodes, resume, tick } from './harness'

afterEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  delete (globalThis as any).__qat_sync
  delete (globalThis as any).__qat_sync_read
})

describe('@qatjs/core/sync, server-rendered', () => {
  it('rendered from the relay, seeded, private; resumed without a node made again', async () => {
    const r = relay()
    r.join('todos', { send() {}, close() {} }).message(JSON.stringify(['j', 1, 0, [['1.a', 1, '0.', '', { text: 'Milk', done: false }], ['2.a', 1, '0.', '1.a', { text: 'Bread', done: true }]], 'a']))
    await tick(10)
    const f = build({
      'a.qx': `import { todos } from './todos.js'\nexport default function A() { return <ul>{for (const t of todos)}<li key={t} class:done={t.done}>{t.text}</li>{/for}</ul> }`,
      'todos.js': `import { shared } from '@qatjs/core/sync'\nexport const todos = shared([], { room: 'todos' })\n`,
    })
    vi.resetModules()
    const server = await import('@qatjs/server')
    // (as a server's own entry: the app imported first, its shared() made before withSync; no socket on a server)
    const ws = (globalThis as any).WebSocket
    ;(globalThis as any).WebSocket = undefined
    const app = (await import(/* @vite-ignore */ f.server)).default
    ;(globalThis as any).WebSocket = ws
    const handler = withSync(server.createHandler({ app, template: TEMPLATE, mode: 'server' } as any), r)
    const res = await handler(new Request('http://localhost/'))
    const html = await res.text()
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(html).toMatch(/<li class="done"[^>]*>(<!--,-->)?Bread<\/li>/)
    expect(html).toContain('<script type="application/json" id="qat-sync">{"todos":[[["1.a"')
    // the browser: from the seed (no socket answers here), the server's nodes claimed
    delete (globalThis as any).__qat_sync
    delete (globalThis as any).__qat_sync_read
    ;(globalThis as any).WebSocket = class {
      close() {}
    }
    let before: Node[] = []
    const { root } = await resume(html, f.client, () => (before = nodes(document.getElementById('app')!)))
    await tick(10)
    expect([...root.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['Milk', 'Bread'])
    expect(nodes(root).filter((n) => !before.includes(n) && n.nodeType !== 8)).toEqual([])
  })
})
