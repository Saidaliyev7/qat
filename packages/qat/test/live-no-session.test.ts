// @vitest-environment happy-dom
// @qatjs/core/live where no session can be opened (no EventSource: happy-dom, `qatjs check --explore`): the
// load is not held — a page that could not subscribe has nothing to leave, and what it closes over
// (a whole component) is not kept for the rest of the page (14 C: explore's heap ran out).
import { expect, it } from 'vitest'
import { root, signal } from '@qatjs/core'

const G: any = globalThis
delete G.EventSource
const posts: string[][] = []
G.fetch = async (_u: string, init: any) => (posts.push(JSON.parse(init.body)), new Response(null, { status: 204 }))
const { live } = await import('../src/live')
const tick = () => new Promise((r) => setTimeout(r, 5))
const fakeLoad = () => ({ data: signal<unknown>(undefined), reload() {}, mutate() {} })

it('a session that cannot open holds no load: the next session subscribes only what is in use', async () => {
  // (the effect's error is the runtime's to report, as any effect's: the page goes on)
  const error = console.error
  console.error = () => {}
  for (let i = 0; i < 3; i++) root((d) => (live(fakeLoad, null, { key: ['gone', i] }), d))()
  console.error = error
  // (the platform has a session now: only the load in use is subscribed)
  const sources: any[] = []
  G.EventSource = class {
    onmessage: any
    constructor() {
      sources.push(this)
    }
  }
  const stop = root((d) => (live(fakeLoad, null, { key: ['here'] }), d))
  sources[0].onmessage({ data: JSON.stringify({ s: 'one' }) })
  await tick()
  expect(posts.at(-1)).toEqual(['["here"]'])
  stop()
})
