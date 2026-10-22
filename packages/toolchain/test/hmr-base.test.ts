// @vitest-environment happy-dom
// The dev client's file key (`base()` in src/client/hmr.js, D218): every registration of a file —
// each bound node, handler, signal — asks for it, so it is taken once per file URL, not per call.
import { expect, it, vi } from 'vitest'

it('base() is taken once per file: a set of registrations parses each URL once', async () => {
  // (no dev server: the flag it writes in place of __QAT_HMR__, and the client's socket, are stubs)
  vi.stubGlobal('__QAT_HMR__', true)
  vi.stubGlobal(
    'WebSocket',
    class {
      onmessage = null
    },
  )
  const ids: string[] = []
  ;(globalThis as any).__qat_dev_reg = { d: (id: string) => ids.push(id), h: (id: string, fn: any) => (ids.push(id), fn) }
  const { hot } = await import('../src/client/hmr.js')
  const RealURL = URL
  let parsed = 0
  vi.stubGlobal(
    'URL',
    class extends RealURL {
      constructor(u: string | URL, b?: string | URL) {
        super(u, b)
        parsed++
      }
    },
  )
  try {
    const file = `${location.origin}/src/components/card.qx`
    const el = document.createElement('div')
    for (let i = 0; i < 500; i++) hot.d(file, `Card.d${i}`, el)
    for (let i = 0; i < 100; i++) hot.h(file, `Card.on:click<button>${i}`, () => {})
    expect(parsed).toBe(1)
    // (another file: one more)
    hot.d(`${location.origin}/src/pages/home.qx`, 'Home.d0', el)
    expect(parsed).toBe(2)
    expect(ids[0]).toBe('src/components/card.qx#Card.d0')
    expect(ids.at(-1)).toBe('src/pages/home.qx#Home.d0')
  } finally {
    vi.unstubAllGlobals()
    delete (globalThis as any).__qat_dev_reg
  }
})
