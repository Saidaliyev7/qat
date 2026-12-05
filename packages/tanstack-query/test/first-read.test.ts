// @vitest-environment happy-dom
// A query read before its first result (D375): `loading`, `data` and `error` read the observer's
// result, which is there once the query's effect has run — a read before that (in a component's
// setup, ahead of its effects; on the server, where no effect runs) threw "Cannot read properties
// of undefined (reading 'fetchStatus')".
import { QueryClient } from '@tanstack/query-core'
import { component, effect, render, root } from '@qatjs/core'
import { describe, expect, it } from 'vitest'
import { query } from '../src/index'

describe('@qatjs/tanstack-query: a read before the first result', () => {
  it('inside an effect that is made before the query’s own has run: loading, no data, no error', () => {
    const client = new QueryClient()
    const seen: unknown[] = []
    root(() => {
      // (an outer effect: the query's effect is queued behind this one's body)
      effect(() => {
        const q = query(() => new Promise<string>(() => {}), { client, key: 'k' })
        seen.push([q.loading(), q.data(), q.error()])
      })
    })
    expect(seen[0]).toEqual([true, undefined, undefined])
  })
  it('in a component’s setup', () => {
    const client = new QueryClient()
    let first: unknown
    const C = () => {
      const q = query(() => new Promise<string>(() => {}), { client, key: 'c' })
      first = [q.loading(), q.data(), q.error()]
      return document.createTextNode('')
    }
    const host = document.createElement('div')
    render(() => component(C, {}) as any, host)
    expect(first).toEqual([true, undefined, undefined])
  })
})
