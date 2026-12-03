// @qatjs/stack (Phase 9a B5): stack frames from each engine, VLQ mappings, and the mapped resolve.
import { describe, expect, it } from 'vitest'
import { decode, frames, resolve, text } from '../src/index'

describe('@qatjs/stack', () => {
  it('frames: V8, Firefox and Safari stacks, newest first; packages are not the app', () => {
    expect(frames('Error: x\n    at explode (http://h/src/boom.qx:6:11)\n    at http://h/node_modules/qat/dist/index.js:1:2')).toEqual([
      { fn: 'explode', file: 'http://h/src/boom.qx', line: 6, col: 11, mapped: false, app: true },
      { fn: '', file: 'http://h/node_modules/qat/dist/index.js', line: 1, col: 2, mapped: false, app: false },
    ])
    expect(frames('explode@http://h/assets/boom-abc.js:3:9\n@http://h/assets/shared/qat-1.js:1:1')).toEqual([
      { fn: 'explode', file: 'http://h/assets/boom-abc.js', line: 3, col: 9, mapped: false, app: true },
      { fn: '', file: 'http://h/assets/shared/qat-1.js', line: 1, col: 1, mapped: false, app: false },
    ])
  })

  it('decode: segments with source, line and column running across lines', () => {
    // (AAAA: 0,0,0,0; SAAS: col 9, line +0, col +9; ;AACA: the next line, original line +1)
    expect(decode('AAAA,SAAS;AACA')).toEqual([
      [
        [0, 0, 0, 0, -1],
        [9, 0, 0, 9, -1],
      ],
      [[0, 0, 1, 9, -1]],
    ])
  })

  it('resolve: a frame through its script’s inline map, on the page’s origin; the cause too; text() as V8 prints it', async () => {
    const map = { version: 3, sources: ['/src/boom.qx'], names: ['explode'], mappings: ';;AAKAA' }
    const script = `x\ny\nthrow 1\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(JSON.stringify(map)).toString('base64')}\n`
    const real = globalThis.fetch
    globalThis.fetch = (async (u: any) => (String(u).startsWith('data:') ? real(u) : new Response(script))) as any
    ;(globalThis as any).location ??= new URL('http://h/')
    try {
      const e = new Error('boom', { cause: 'why' })
      e.stack = 'Error: boom\n    at f (http://h/assets/boom-abc.js:3:1)'
      const r = await resolve(e)
      expect(r.frames).toEqual([{ fn: 'explode', file: '/src/boom.qx', line: 6, col: 1, mapped: true, app: true }])
      expect(r.cause).toMatchObject({ type: 'Error', message: 'why' })
      expect(text(r)).toBe('Error: boom\n    at explode (/src/boom.qx:6:1)\nCaused by: Error: why')
    } finally {
      globalThis.fetch = real
    }
  })

  it('resolve: a thrown value JSON cannot say — a BigInt, a circle — is said as a string, and the error is kept (D367)', async () => {
    const e = new Error('Saving failed', { cause: 7n })
    e.stack = ''
    expect(await resolve(e)).toMatchObject({ type: 'Error', message: 'Saving failed', cause: { type: 'Error', message: '7', frames: [] } })
    const circle: any = {}
    circle.self = circle
    expect(await resolve(circle)).toMatchObject({ type: 'Error', message: '[object Object]', frames: [] })
  })
})
