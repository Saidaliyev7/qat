// 10b's definition of done: nothing in this phase sends data anywhere — no network call from any 10b
// code path outside the app's own configured endpoints. Two checks:
//   - the sources: no network API in a 10b file, but the dev count client's POST to its own dev
//     server (`/@qatjs/count`, same origin);
//   - running them: the build-time paths (the profile's decisions, `--suggest`, `mode: 'auto'`, the
//     static() runner) with every network API of the process replaced by one that records a call —
//     none is made.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { autoModes } from '../src/auto-mode.js'
import { decisions, readProfile, suggest } from '../src/profile.js'

const repo = join(import.meta.dirname, '../../..')
/** every file 10b added or gave a code path, and the network calls each may make */
const FILES: [string, RegExp[]][] = [
  ['packages/toolchain/src/client/count.js', [/fetch\('\/@qatjs\/count'/]],
  ['packages/toolchain/src/profile.js', []],
  ['packages/toolchain/src/auto-mode.js', []],
  ['packages/toolchain/src/static-eval.js', []],
  ['packages/toolchain/src/static-props.js', []],
  ['packages/qat/src/incremental.ts', []],
  ['packages/qat/src/collections.ts', []],
  ['packages/compiler/src/incremental.ts', []],
  ['packages/qat/src/cold.ts', []],
  ['packages/compiler/src/cold.ts', []],
  ['packages/ui/intl/load-az.js', []],
]
/** a call or a construction of a network API (a word in a string is not one) */
const NETWORK = /\b(fetch|sendBeacon)\s*\(|\bnew\s+(XMLHttpRequest|WebSocket|EventSource|RTCPeerConnection)\b|\b(http|https|net|tls|dgram)\.(request|get|connect|createConnection)\b|from 'node:(http|https|net|tls|dgram)'/g

describe('10b sends nothing anywhere', () => {
  it('its sources: no network API, but the dev count client posting to its own dev server', () => {
    for (const [file, allowed] of FILES) {
      const src = readFileSync(join(repo, file), 'utf8').replace(/^\s*(\/\/|\*).*$/gm, '')
      const calls = [...src.matchAll(NETWORK)].map((m) => src.slice(m.index, m.index + 40))
      expect(
        calls.filter((c) => !allowed.some((a) => a.test(c))),
        file,
      ).toEqual([])
      for (const a of allowed) expect(src, `${file}: ${a}`).toMatch(a)
    }
  })
  it('running them: decisions, --suggest and mode: auto on the shop make no network call', () => {
    const G = globalThis as any
    const saved = { fetch: G.fetch, XMLHttpRequest: G.XMLHttpRequest, WebSocket: G.WebSocket }
    const made: string[] = []
    G.fetch = (u: unknown) => (made.push(String(u)), Promise.reject(new Error('no network')))
    G.XMLHttpRequest = function () {
      made.push('XMLHttpRequest')
    }
    G.WebSocket = function (u: unknown) {
      made.push(String(u))
    }
    try {
      const shop = join(repo, 'examples/shop')
      const profile = join(import.meta.dirname, 'fixtures/shop-profile.json')
      decisions(shop, { plan: new Map(), deferred: new Map(), dataOmit: new Map() }, readProfile(profile))
      suggest(shop, profile)
      const routes = readFileSync(join(shop, 'src/routes.js'), 'utf8').replace("page('./pages/cart.tsx')", "page('./pages/cart.tsx', { mode: 'auto' })")
      autoModes(shop, join(shop, 'src/routes.js'), routes)
    } finally {
      Object.assign(G, saved)
    }
    expect(made).toEqual([])
  })
})

// Phase 12: opt-in, and nothing sent anywhere but the app's own server — its relay (@qatjs/core/sync, by
// default this origin's /__qat/sync), its remotes' manifests it configured (@qatjs/federate/live),
// its own build's versions.json (@qatjs/core/version, 11b). The relay itself only listens.
const FILES_12: [string, RegExp[]][] = [
  ['packages/qat/src/sync.ts', [/new WebSocket\(url\)/]],
  ['packages/qat/src/version-live.ts', []],
  ['packages/federate/src/live.ts', [/fetch\(u, \{ cache: 'no-store' \}\)/]],
  ['packages/sync-server/src/index.ts', [/from 'node:http'/]],
  ['packages/toolchain/src/upgrade/signatures.js', []],
  // (B2: the page's session with its own server — this origin's /__qat/live)
  ['packages/qat/src/live.ts', [/fetch\('\/__qat\/live\?s=' \+ id/, /new EventSource\('\/__qat\/live'\)/]],
  ['packages/qat/src/live-ws.ts', [/new WebSocket\(new URL\('\/__qat\/live'/]],
  ['packages/server/src/live.ts', []],
  ['packages/toolchain/src/live-server.js', []],
  // (B3: a scenario holds requests back — a mutate's commit is the app's own, run at commit)
  ['packages/qat/src/scenario.ts', []],
  // (it names such calls in its messages: `fetch(…)`, `new WebSocket(…)`, text in a comment)
  ['packages/compiler/src/scenario.ts', [/fetch\(…\)/, /new WebSocket\(…\)/]],
  // (13.1: a secret's wrapper and the analysis that follows it — nothing sent)
  ['packages/qat/src/secret.ts', []],
  ['packages/compiler/src/secrets.ts', []],
  ['packages/toolchain/src/secrets.js', []],
  ['packages/language/src/secrets.ts', []],
  // (13.2: the vault — its server copy is the app's own endpoint, `configure({ url })`, default
  // /__qat/vault; its sync goes through the relay @qatjs/core/sync names, the app's /__qat/sync)
  ['packages/vault/src/index.ts', [/fetch\(o\.url \+/]],
  ['packages/vault/src/setup.ts', []],
  ['packages/vault/src/escrow.ts', []],
  ['packages/vault/src/words.ts', []],
  ['packages/vault/src/sync.ts', [/new WebSocket\(url\)/]],
  ['packages/server/src/vault.ts', []],
  ['packages/compiler/src/vault.ts', []],
  ['packages/toolchain/src/vault-server.js', []],
  ['packages/ui/components/vault/vault.qx', []],
  ['packages/ui/components/vault/vault.tsx', []],
]
describe('Phase 12 sends nothing but to the app’s own server', () => {
  it('its sources: the relay socket, the configured remotes’ manifests; the relay listens only', () => {
    for (const [file, allowed] of FILES_12) {
      const src = readFileSync(join(repo, file), 'utf8').replace(/^\s*(\/\/|\*).*$/gm, '')
      const calls = [...src.matchAll(NETWORK)].map((m) => src.slice(m.index, m.index + 40))
      expect(
        calls.filter((c) => !allowed.some((a) => a.test(c))),
        file,
      ).toEqual([])
      for (const a of allowed) expect(src, `${file}: ${a}`).toMatch(a)
    }
    // (@qatjs/core/sync's socket: `o.url` or this origin's relay, resolved against the page)
    expect(readFileSync(join(repo, 'packages/qat/src/sync.ts'), 'utf8')).toContain("new URL(o.url ?? '/__qat/sync', location.href)")
    // (the relay's only import of node:http is its types: it attaches to the app's own server)
    expect(readFileSync(join(repo, 'packages/sync-server/src/index.ts'), 'utf8')).toMatch(/import type \{ IncomingMessage, Server \} from 'node:http'/)
  })
})
