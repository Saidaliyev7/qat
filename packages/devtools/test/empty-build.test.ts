// @vitest-environment happy-dom
// snapshot() in a build that registers nothing (D375): a production build has the compiler's
// devtools hooks only when it is made for them, so snapshot() listed 0 signals and 0 instances
// there, in silence — which read as an app with no state.
import { signal } from '@qatjs/core'
import { describe, expect, it, vi } from 'vitest'
import { register, snapshot } from '../src/index'

describe('@qatjs/devtools: a build without its hooks', () => {
  it('snapshot() says so, once; after something registered it says nothing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(Object.keys(snapshot().signals)).toEqual([])
      snapshot()
      expect(warn.mock.calls.map((c) => String(c[0]))).toEqual([expect.stringContaining('this build registers no state with devtools')])
      expect(String(warn.mock.calls[0][0])).toContain('qatjs compress --report')
      warn.mockClear()
      register('state', 'src/a.qx#A.n', signal(1))
      expect(snapshot().signals).toEqual({ 'src/a.qx#A.n': 1 })
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })
})
