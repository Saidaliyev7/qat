// The zoneless provider by the name the installed Angular has for it (D375): beside Angular 19 the
// bridge's import of `provideZonelessChangeDetection` failed, and the component's place stayed empty.
import { describe, expect, it } from 'vitest'
import { zoneless, zonelessOf } from '../src/zoneless'

describe('@qatjs/bridge-angular: zoneless change detection', () => {
  it('Angular 20 and later by its name, 18 and 19 by the experimental one', () => {
    const now = () => 'now'
    const experimental = () => 'experimental'
    expect(zonelessOf({ provideZonelessChangeDetection: now, provideExperimentalZonelessChangeDetection: experimental })).toBe(now)
    expect(zonelessOf({ provideExperimentalZonelessChangeDetection: experimental })).toBe(experimental)
  })
  it('an Angular with neither is said, with its version', () => {
    expect(() => zonelessOf({ VERSION: { full: '17.3.1' } })).toThrow(/this Angular \(17\.3\.1\) has no zoneless change detection.*Angular 20 or later/)
  })
  it('the installed Angular gives a provider', () => {
    expect(zoneless()).toBeTruthy()
  })
})
