// SPDX-License-Identifier: MIT
// `@qatjs/core/version` (11b B2, D300): a new deploy never breaks an open session (level 0). The page runs
// the build its `<meta name="qat-version">` names (`qatjs compress` writes it when the app uses this
// entry); the deploy keeps the earlier builds' chunks, so the session keeps loading its own. At each
// navigation and when the tab comes back, dist/versions.json is read: a newer build sets `outdated`
// (a "new version available" bar reads it; nothing reloads). A navigation to a path only the newer
// build has a route for loads that build, as a full navigation.
// (built apart: it shares no code with the core's split and must not move its bytes)
import { signal } from '@qatjs/core'

// (its id read at each check: a live switch moves it, @qatjs/core/version/live)
const meta = globalThis.document?.querySelector<HTMLMetaElement>('meta[name=qat-version]')
/**
 * a newer build than the one this page runs is deployed: null until one is found, then its
 * versions.json (truthy: a "new version available" bar reads it; a live switch reads what it says)
 */
export const outdated = signal<any>(null)
/** read versions.json (its URL made new, past any cache): the newest build's entry, and the earlier ones */
export const check = (): Promise<any> =>
  fetch(((import.meta as any).env?.BASE_URL ?? '/') + 'versions.json?' + Date.now())
    .then((r) => r.json())
    .then((v) => (v.current.id != meta!.content && outdated.set(v), v), () => {})
if (meta) {
  for (const e of ['visibilitychange', 'popstate']) addEventListener(e, check)
  const push = history.pushState
  history.pushState = function (this: History, s: any, t: string, u?: string | URL | null) {
    check()
    // (a path only the newer build routes — the build writes one pattern of them per earlier build: that build, loaded)
    const only = outdated()?.current.added[meta.content]
    return only && RegExp(only).test(new URL(u!, location as any).pathname) ? location.assign(u!) : push.call(this, s, t, u)
  }
}
