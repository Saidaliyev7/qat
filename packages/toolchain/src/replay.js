// `qatjs replay` and `qatjs repro` (Phase 8 §6.3): a snapshot or a bug report (@qatjs/devtools'
// snapshot() / report(): `snapshot` v1, its action log a `sequence` v1) back into a running app.
//
//   qatjs replay snapshot.json            qatjs dev, every page starting in that state
//   qatjs replay bug.json                 … and the recorded steps replayed with their timing,
//                                       paused on the first onError
//   qatjs replay bug.json --to-test       the replay headless, then a Playwright test of the same steps
//                                       that asserts the nodes the handlers' write sets reach (graph)
//   qatjs repro bug.json                  tests/repro/<n>.test.ts: the replay in happy-dom (Vitest),
//                                       asserting the signals' final values
//
// The structure comes from the program graph (.qat/graph.json, D194), never from the source.
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { readManifest } from '@qatjs/schemas'

/**
 * A snapshot, a report (a snapshot with a sequence), or a bare sequence, as `{ snapshot, sequence }`.
 * @param {string} file
 */
export function readBug(file) {
  const json = JSON.parse(readFileSync(file, 'utf8'))
  const doc = readManifest(json)
  if (doc.$schema.includes('/sequence/')) return { snapshot: doc.start ?? null, sequence: doc }
  if (doc.patch) throw new Error(`${basename(file)}: a patch, not a snapshot (restore(patch) applies it in the page)`)
  return { snapshot: doc, sequence: doc.sequence ? readManifest(doc.sequence) : null }
}

/** @param {string} root */
function needDevtools(root) {
  try {
    createRequire(join(root, 'package.json')).resolve('@qatjs/devtools')
  } catch {
    throw new Error(`qatjs replay: ${root} does not depend on @qatjs/devtools (it restores the state in the page): add it to devDependencies`)
  }
}

/**
 * @param {string} file
 * @param {string} root
 * @param {{ port?: number, toTest?: boolean, out?: string, open?: boolean, log?: (s: string) => void }} o
 */
export async function replayCommand(file, root, o = {}) {
  const { snapshot, sequence } = readBug(file)
  needDevtools(root)
  const log = o.log ?? console.log
  const { dev } = await import('./dev.js')
  // (a report: the state before its first step; a snapshot: itself)
  const replay = { start: sequence ? sequence.start : snapshot, sequence, play: !o.toTest }
  const server = await dev({ root, port: o.toTest ? 0 : (o.port ?? 5173), replay, log: o.toTest ? null : log })
  const start = sequence?.url ?? snapshot?.url ?? '/'
  const url = new URL(start, server.url).href
  if (!o.toTest) {
    log(`qatjs replay: ${relative(process.cwd(), file)} → ${url}${sequence ? ` (${sequence.steps.length} steps, paused on the first error)` : ''}`)
    if (o.open) {
      const { spawn } = await import('node:child_process')
      spawn(process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open', [url], { stdio: 'ignore', detached: true }).unref()
    }
    return new Promise(() => {})
  }
  try {
    if (!sequence) throw new Error('qatjs replay --to-test: the file has no action log (a report() has one, a snapshot() has not)')
    const out = resolve(root, o.out ?? `tests/replay/${basename(file).replace(/\.json$/, '')}.spec.ts`)
    const test = await toTest({ root, server, url, file, sequence, snapshot, out })
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, test.code)
    log(`qatjs replay --to-test: ${relative(process.cwd(), out)} (${sequence.steps.length} steps, ${test.asserts} assertions; review it)`)
    return 0
  } finally {
    await server.close()
  }
}

/** the browser: Playwright, from the app (or the toolchain) */
async function chromium(/** @type {string} */ root) {
  const { pathToFileURL } = await import('node:url')
  for (const name of ['playwright-core', 'playwright', '@playwright/test']) {
    try {
      const m = await import(pathToFileURL(createRequire(join(root, 'package.json')).resolve(name)).href)
      if (m.chromium ?? m.default?.chromium) return m.chromium ?? m.default.chromium
    } catch {}
  }
  try {
    return (await import('playwright-core')).chromium
  } catch {
    throw new Error('qatjs replay --to-test: it runs the replay in Chrome through Playwright, which is not installed (an optional peer of @qatjs/toolchain) — npm i -D @playwright/test, or playwright-core for the browser alone; the test it writes needs @playwright/test to run')
  }
}

/**
 * The bound nodes (graph `dom` nodes) a handler's write set reaches: its writes, the writes of the
 * actions it calls, then everything that reads those (through derived values) and is a node.
 * @param {any} graph @param {string[]} handlers
 */
export function touchedNodes(graph, handlers) {
  const signals = new Set()
  for (const h of handlers) {
    const n = graph.node(h)
    for (const w of n?.writes ?? []) signals.add(w)
    for (const c of n?.calls ?? []) {
      const called = graph.node(c)
      for (const w of called?.writes ?? []) signals.add(w)
    }
  }
  const out = new Set()
  for (const s of signals) for (const id of graph.reach(s, { kinds: ['reads'], direction: 'in' })) if (graph.node(id)?.kind === 'dom') out.add(id)
  return [...out]
}

/** @param {string} s */
const q = (s) => JSON.stringify(s)

/**
 * Replay headless, then the test: the same steps (Playwright actions) and, at the end, what the
 * page shows in the nodes the steps' handlers touch.
 * @param {{ root: string, server: any, url: string, file: string, sequence: any, snapshot: any, out: string }} a
 */
async function toTest({ root, server, url, file, sequence, snapshot, out }) {
  const { readGraph } = await import('@qatjs/graph')
  const browser = await (await chromium(root)).launch({ channel: process.env.QAT_CHROME_CHANNEL ?? 'chrome' })
  try {
    const page = await browser.newPage()
    await page.goto(url)
    await page.waitForFunction(() => /** @type {any} */ (globalThis).__qat_devtools, null, { timeout: 30_000 })
    // (the replay itself: the page's import map resolves it)
    await page.evaluate(() => import(/** @type {any} */ ('@qatjs/devtools/replay')))
    // (the page started in the start state; the steps run here, awaited, so the result is known)
    const result = await page.evaluate(async (/** @type {any} */ seq) => {
      const dt = /** @type {any} */ (globalThis).__qat_devtools
      await dt.ready
      return dt.replay({ ...seq, start: null }, { noRestore: true })
    }, { ...sequence, start: null })
    server.graph.flush()
    for (let i = 0; i < 100 && !existsSync(server.graph.file); i++) await new Promise((r) => setTimeout(r, 50))
    const graph = readGraph(readFileSync(server.graph.file, 'utf8'))
    const steps = sequence.steps.slice(0, result.paused ? result.paused.step + 1 : result.missing ? result.missing.step : sequence.steps.length)
    const handlers = [...new Set(steps.flatMap((/** @type {any} */ s) => [s.handler, ...(s.writes ?? []).map((/** @type {any} */ w) => w.handler)]).filter(Boolean))]
    const ids = touchedNodes(graph, handlers)
    // what each touched node shows now: by its graph node's bindings (text, value, attributes)
    const nodes = await page.evaluate(
      (/** @type {[string[], Record<string, string[]>]} */ [ids, binds]) => {
        const dt = /** @type {any} */ (globalThis).__qat_devtools
        return ids.flatMap((/** @type {string} */ id) =>
          dt.nodes(id).slice(0, 3).map((/** @type {any} */ el) => {
            const sel = dt.selector(el)
            const all = [...document.querySelectorAll(sel)]
            const attrs = /** @type {Record<string, string | null>} */ ({})
            for (const b of binds[id] ?? []) if (b !== 'text' && b !== 'ref' && !b.includes(':') && b !== 'value') attrs[b] = el.getAttribute(b)
            return { id, selector: sel, nth: all.length > 1 ? all.indexOf(el) : -1, text: (binds[id] ?? []).includes('text') ? el.textContent : null, value: 'value' in el && ((binds[id] ?? []).includes('value') || (binds[id] ?? []).includes('bind:value')) ? String(el.value) : null, attrs }
          }),
        )
      },
      [ids, Object.fromEntries(ids.map((id) => [id, graph.node(id)?.binds ?? []]))],
    )
    return { ...writeTest({ file, sequence, snapshot, steps, nodes, result, out, root }) }
  } finally {
    await browser.close()
  }
}

/** a Playwright step for a sequence step */
function action(/** @type {any} */ s) {
  const at = (/** @type {string} */ sel) => `page.locator(${q(sel)})`
  if (s.kind === 'navigate') return `await page.evaluate((u) => (globalThis as any).__qat_devtools.navigate(u), ${q(s.url ?? '/')})`
  if (s.kind !== 'event') return `// (${s.kind}: not a user action)`
  switch (s.event) {
    case 'input':
      return typeof s.value === 'boolean' ? `await ${at(s.target)}.setChecked(${s.value})` : `await ${at(s.target)}.fill(${q(String(s.value ?? ''))})`
    case 'change':
      return typeof s.value === 'boolean' ? `await ${at(s.target)}.setChecked(${s.value})` : `await ${at(s.target)}.evaluate((el: any, v) => ((el.value = v), el.dispatchEvent(new Event('change', { bubbles: true }))), ${q(String(s.value ?? ''))})`
    case 'click':
      return `await ${at(s.target)}.click()`
    case 'dblclick':
      return `await ${at(s.target)}.dblclick()`
    case 'submit':
      return `await ${at(s.target)}.dispatchEvent('submit')`
    case 'keydown':
      return `await ${at(s.target)}.press(${q(s.key ?? '')})`
    case 'keyup':
      return `// (keyup ${s.key ?? ''}: part of the press above)`
    default:
      return `await ${at(s.target)}.dispatchEvent(${q(s.event)})`
  }
}

/**
 * @param {{ file: string, sequence: any, snapshot: any, steps: any[], nodes: any[], result: any, out: string, root: string }} a
 */
function writeTest({ file, sequence, steps, nodes, result, out }) {
  const lines = []
  let last = 0
  for (const s of steps) {
    const wait = Math.min(5000, Math.max(0, s.at - last))
    last = s.at
    if (wait >= 20) lines.push(`  await page.waitForTimeout(${Math.round(wait)})`)
    lines.push(`  // ${s.kind === 'event' ? `${s.event} ${s.target}` : `${s.kind} ${s.url ?? ''}`}${s.handler ? ` → ${s.handler}` : ''}`)
    lines.push('  ' + action(s))
  }
  lines.push('  // (what the last step started: a load, a navigation)', '  await page.waitForTimeout(300)')
  let asserts = 0
  const checks = []
  for (const n of nodes) {
    const loc = `page.locator(${q(n.selector)})${n.nth >= 0 ? `.nth(${n.nth})` : ''}`
    checks.push(`  // ${n.id}`)
    if (n.text !== null) checks.push(`  await expect(${loc}).toHaveText(${q(n.text)})`), asserts++
    if (n.value !== null) checks.push(`  await expect(${loc}).toHaveValue(${q(n.value)})`), asserts++
    for (const [k, v] of Object.entries(n.attrs)) {
      if (v === null) checks.push(`  await expect(${loc}).not.toHaveAttribute(${q(k)})`)
      else checks.push(`  await expect(${loc}).toHaveAttribute(${q(k)}, ${q(/** @type {string} */ (v))})`)
      asserts++
    }
  }
  const start = sequence.start
  const name = basename(file)
  const code = `// REVIEW: generated by \`qatjs replay ${name} --to-test\` (Qat Phase 8). A starting point, not a
// verdict: read each step and assertion before relying on it, then remove this line.
//
// It replays ${steps.length} recorded step${steps.length === 1 ? '' : 's'} from ${q(sequence.url)} and asserts the nodes the handlers'
// write sets reach (from the program graph), not the whole page.${result.paused ? `\n// The recording reached onError at step ${result.paused.step + 1}: ${String(result.paused.error).replace(/\n/g, ' ')}` : ''}
// Run it against \`qatjs dev\`: the page needs @qatjs/devtools to start in the recorded state.
import { expect, test } from '@playwright/test'

/** the state before the first step (${relative(dirname(out), file).replace(/\\/g, '/')}: sequence.start) */
const start = ${JSON.stringify(start, null, 2).replace(/\n/g, '\n')}

test(${q(`replay: ${name}`)}, async ({ page }) => {
  await page.addInitScript((s) => ((globalThis as any).__qat_restore = s), start)
  await page.goto(${q(sequence.url)})
  await page.waitForFunction(() => (globalThis as any).__qat_devtools?.ready)
  await page.evaluate(() => (globalThis as any).__qat_devtools.ready)
${lines.join('\n')}
${checks.join('\n')}
})
`
  return { code, asserts }
}

/**
 * `qatjs repro bug.json`: tests/repro/<n>.test.ts (and the report beside it as <n>.json), a Vitest
 * test in happy-dom that replays the report and asserts the signals' final values.
 * @param {string} file @param {string} root @param {{ out?: string, log?: (s: string) => void }} o
 */
export async function reproCommand(file, root, o = {}) {
  const { snapshot, sequence } = readBug(file)
  if (!sequence) throw new Error('qatjs repro: the file has no action log (a report() has one, a snapshot() has not)')
  needDevtools(root)
  const dir = join(root, 'tests/repro')
  const taken = existsSync(dir) ? readdirSync(dir).map((f) => Number(/^(\d+)\.test\.ts$/.exec(f)?.[1] ?? 0)) : []
  const n = Math.max(0, ...taken) + 1
  const out = o.out ? resolve(root, o.out) : join(dir, `${n}.test.ts`)
  mkdirSync(dirname(out), { recursive: true })
  const json = out.replace(/\.test\.ts$/, '.json')
  writeFileSync(json, JSON.stringify({ ...(snapshot ?? {}), sequence }, null, 2) + '\n')
  const first = sequence.steps.find((/** @type {any} */ s) => s.error)?.error
  const code = `// @vitest-environment happy-dom
// REVIEW: generated by \`qatjs repro ${basename(file)}\` (Qat Phase 8). A starting point, not a verdict: read
// the expectations before relying on them, then remove this line.
//
// The recorded steps (${basename(json)}: ${sequence.steps.length} step${sequence.steps.length === 1 ? '' : 's'} from ${q(sequence.url)}) replayed in the pure
// runtime — happy-dom, no browser — and the signals they wrote compared by program-graph id.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { repro } from '@qatjs/toolchain/src/repro.js'

const bug = JSON.parse(readFileSync(join(import.meta.dirname, ${q(basename(json))}), 'utf8'))

it(${q(`repro ${basename(out, '.test.ts')}: ${basename(file)}`)}, async () => {
  const r = await repro(join(import.meta.dirname, ${q(relative(realpathSync(dirname(out)), realpathSync(root)).replace(/\\/g, '/') || '.')}), bug)
  expect(r.missing).toBeUndefined()
${first ? `  // the recording reached onError: the replay does too\n  expect(r.errors[0]).toBe(${q(first)})\n` : ''}  expect(r.values).toEqual(${JSON.stringify(sequence.expect, null, 2).replace(/\n/g, '\n  ')})
}, 60_000)
`
  writeFileSync(out, code)
  ;(o.log ?? console.log)(`qatjs repro: ${relative(process.cwd(), out)} (${sequence.steps.length} steps, ${Object.keys(sequence.expect).length} signals; review it)`)
  return 0
}
