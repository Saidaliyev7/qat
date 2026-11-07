// Without `@qatjs/core/deep/collections`, Map and Set are not deep: they pass through as plain values.
import { describe, expect, it } from 'vitest'
import { deep } from '../src/deep'

describe('@qatjs/core/deep without collections', () => {
  it('passes Map and Set through untouched', () => {
    const m = new Map()
    const s = new Set()
    expect(deep(m)).toBe(m)
    expect(deep(s)).toBe(s)
    expect(deep({ m }).m).toBe(m)
  })
  it('still proxies plain objects and arrays', () => {
    const o = { a: [1] }
    expect(deep(o)).not.toBe(o)
    expect(deep(o).a).not.toBe(o.a)
  })
})
