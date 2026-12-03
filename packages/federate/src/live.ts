// SPDX-License-Identifier: MIT
/**
 * `@qatjs/federate/live` (Phase 12 A2, D311): each federation remote's newer deploy switched into
 * the open page on its own, as @qatjs/core/version/live switches the shell's. A shell imports it (in its
 * main.js); a remote takes part when it is a live build (it imports `@qatjs/core/version/live` too), and
 * `qatjs federate` writes its build id and its elements' contract (a hash of custom-elements.json)
 * into its qat.json.
 *
 * When the page comes back or navigates, each remote's qat.json is read again. A newer build:
 *   - of a remote the shell pins (`pin: ['payments']` in its qat.federate.js) is not switched;
 *   - with another contract is not switched: the shell's code was checked against the running one;
 *   - of a framework remote (React, Vue, Angular) is not switched: its next full load has it;
 *   - that uses a runtime unit the shell's trimmed core leaves out is not switched (the next full
 *     load stops with the boot's error, naming it: rebuild the shell);
 *   - else @qatjs/core/version/live decides from the remote's versions.json, as it does for the shell —
 *     state signatures, routes, api, markup — and at a quiet moment imports the remote's changed
 *     components and re-creates them where they are.
 * A remote that is kept does not hold the others back. `__qat.explain('remotes')` says where each
 * one stands, and why.
 * @example import '@qatjs/federate/live'
 */
// (built apart: it shares no code with the package's split, and must not move @qatjs/federate's bytes)
import { into } from '@qatjs/core/version/live'

type Status = { running: string; newest: string | null; state: 'running' | 'waiting' | 'switched' | 'kept' | 'pinned'; reason: string | null }
const G: any = globalThis

/** each remote's switch: its running build, the newest seen, where it stands and why */
export const remotes: Record<string, Status> = {}

const json = (u: string | URL) => fetch(u, { cache: 'no-store' }).then((r) => r.json())

/** read each remote's qat.json again; a newer build of one switches that one alone */
export const check = (): Promise<unknown> =>
  Promise.all(
    Object.values<any>(G.__qat_federation ?? {}).map(async (r) => {
      if (r.error || r.dev || !r.build) return
      const s = (remotes[r.name] ??= { running: r.build, newest: null, state: 'running', reason: null })
      if ((G.__qat_federation_pin ?? []).includes(r.name)) return void Object.assign(s, { state: 'pinned', reason: 'the shell pins it' })
      if (s.state == 'waiting') return
      try {
        const m = await json(r.url)
        if (!m.build || m.build == s.running || m.build == s.newest) return
        s.newest = m.build
        // (core trimming: the page runs the shell's trimmed core — what the boot's checkUnits kept — and
        // a build that uses a unit it left out is not switched in: the running one goes on)
        const core = G.__qat_federation_core
        const unit = core && (m.uses ?? []).find((u: string) => core.trimmed.includes(u.split(':')[0]) || (core.events && u.split(':')[1] && !core.events.includes(u.split(':')[1])))
        const why =
          m.contract != r.contract
            ? 'its contract changed (custom-elements.json)'
            : (m.framework ?? 'qat') != 'qat'
              ? `a ${m.framework} remote switches at the next full load`
              : unit
                ? `it uses ${unit}, which the shell's core leaves out (rebuild the shell)`
                : null
        if (why) return void Object.assign(s, { state: 'kept', reason: why })
        s.state = 'waiting'
        const v = await json(new URL('versions.json', r.url))
        const no = v.current.id != m.build ? 'its versions.json is not the build its qat.json names' : await into(v, new URL('./', r.url).href, s.running, (w) => (s.reason = w))
        if (no) return void Object.assign(s, { state: 'kept', reason: no })
        Object.assign(s, { running: m.build, state: 'switched', reason: null })
        G.__qat_federation[r.name] = { ...m, name: r.name, url: r.url, source: r.source }
      } catch (e: any) {
        Object.assign(s, { state: 'kept', reason: 'the switch failed: ' + e.message })
      }
    }),
  )

if (G.document) {
  // (when the page comes back, and at each navigation: as @qatjs/core/version reads the shell's versions.json)
  G.document.addEventListener('visibilitychange', () => G.document.visibilityState == 'visible' && check())
  G.addEventListener('popstate', check)
  const push = history.pushState
  history.pushState = function (this: History, ...a: [any, string, (string | URL | null)?]) {
    check()
    return push.apply(this, a)
  }
  const q = (G.__qat ??= {})
  const explain = q.explain
  q.explain = (what: unknown, ...a: unknown[]) => (what == 'remotes' ? structuredClone(remotes) : explain?.(what, ...a))
}
