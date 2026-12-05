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
  if (!f) throw Error(`@qatjs/bridge-angular needs Angular 20 or later: ${core.VERSION?.full} has no zoneless change detection`)
  return f
}

/** the zoneless provider of the installed Angular */
// (each name read from the namespace where it stands: the namespace handed on as a value kept
// all of Angular in the build — 125 kB where the bridge's runtime is under 100)
export const zoneless = () => zonelessOf({ provideZonelessChangeDetection: ng.provideZonelessChangeDetection, provideExperimentalZonelessChangeDetection: (ng as any).provideExperimentalZonelessChangeDetection, VERSION: ng.VERSION })()
