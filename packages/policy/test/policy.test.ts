// @vitest-environment happy-dom
// @qatjs/policy (Phase 9a B3): can() asks the provided resolver; the nearest provider wins; code
// outside the owner tree uses the last one provided; a resolver that reads signals is reactive;
// with none provided, nothing is allowed.
import { effect, root, signal } from '@qatjs/core'
import { describe, expect, it } from 'vitest'
import { can, providePolicy } from '../src/index'

describe('can()', () => {
  it('no resolver: denied', () => expect(root(() => can('orders.cancel'))).toBe(false))
  it('the provided resolver decides; a nested provider wins below it (a resolver swapped)', () => {
    root(() => {
      providePolicy((p) => p === 'orders.place')
      expect([can('orders.place'), can('orders.cancel')]).toEqual([true, false])
      root(() => {
        // (another auth backend: a token's scopes)
        const scopes = ['orders.cancel']
        providePolicy((p) => scopes.includes(p))
        expect([can('orders.place'), can('orders.cancel')]).toEqual([false, true])
      })
      expect(can('orders.cancel')).toBe(false)
    })
  })
  it('a handler outside the owner tree: the last resolver provided', () => {
    root(() => providePolicy((p) => p === 'reports.view'))
    expect([can('reports.view'), can('orders.cancel')]).toEqual([true, false])
  })
  it('a resolver that reads a signal: a block on can() follows the role', () => {
    const role = signal<'customer' | 'staff'>('customer')
    const seen: boolean[] = []
    root(() => {
      providePolicy((p) => (role() === 'staff' ? true : p === 'orders.place'))
      effect(() => void seen.push(can('orders.cancel')))
    })
    role.set('staff')
    role.set('customer')
    expect(seen).toEqual([false, true, false])
  })
})
