// On a server (no document) the last resolver provided is another request's: outside its owner
// tree, can() says no; inside, each tree has its own.
import { root } from '@qatjs/core'
import { describe, expect, it } from 'vitest'
import { can, providePolicy } from '../src'

describe('@qatjs/policy on a server', () => {
  it('inside its tree each request has its own resolver; outside any tree, can() says no', () => {
    const seen: boolean[] = []
    root(() => {
      providePolicy(() => true)
      seen.push(can('orders.cancel' as never))
    })
    root(() => {
      providePolicy(() => false)
      seen.push(can('orders.cancel' as never))
    })
    expect(seen).toEqual([true, false])
    expect(can('orders.cancel' as never)).toBe(false)
  })
})
