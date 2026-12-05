// SPDX-License-Identifier: MIT
/**
 * Angular's zoneless change detection, by the name the installed Angular has for it:
 * `provideZonelessChangeDetection` (Angular 20 and later), `provideExperimentalZonelessChangeDetection`
 * (18 and 19). The bridge imported the first by name, so beside Angular 19 the import itself failed
 * and the component's place stayed empty, with nothing said (D375). An Angular with neither is said.
 */
import * as ng from '@angular/core'

/** @internal the provider of `core` (the installed `@angular/core`), or an error that names its version */
export const zonelessOf = (core: any): (() => any) => {
  const f = core.provideZonelessChangeDetection ?? core.provideExperimentalZonelessChangeDetection
  if (!f) throw new Error(`@qatjs/bridge-angular: this Angular (${core.VERSION?.full ?? 'unknown version'}) has no zoneless change detection, which the bridge renders with — it needs Angular 20 or later (it is tested with 22)`)
  return f
}

/** the zoneless provider of the installed Angular */
export const zoneless = () => zonelessOf(ng)()
