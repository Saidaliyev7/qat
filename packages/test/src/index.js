// qat/test (9c B2, additions §6.4): reactive-graph tests. `render()` mounts a component in the
// test's document (happy-dom); each action — a click, an input, a key, a load's response, a
// navigation, the unmount — returns what it did: the elements whose text, attributes or children
// changed, and how many effects ran. `expect(r.click('#add')).toUpdate(['#total', '#count'])` holds
// it to exactly those nodes; a failure lists the nodes updated and not expected, and expected and
// not updated, each with its graph id. The actions are recorded as a sequence (v1), which
// `qatjs replay` and `qatjs repro` take.
//
//   import { render } from '@qatjs/test'
//   const r = render(Cart, { items: [] }, { mock: { api } })
//   expect(r.click('button.add')).toUpdate(['.count', '.total'])
//   expect(await r.resolve('api.pay', { id: 'A1' })).toUpdate(['.receipt'])
import { component, render as mount } from '@qatjs/core'
import { expect } from 'vitest'
import { graphs, runs } from './counter.js'
import { assertRules } from './rules.js'

/** @type {((el: Element) => string[]) | null} */ let idsOf = null
/** @type {((id: string) => Element[]) | null} */ let nodesOf = null
/** @type {any} */ let devtools = null
// (the graph ids, when the component was compiled for a test: a recording build registers its bound nodes)
await import('@qatjs/devtools').then(
  (m) => ((devtools = m), (idsOf = m.idsOf), (nodesOf = m.nodes)),
  () => {},
)

const flush = () => new Promise((r) => setTimeout(r, 0))

/**
 * The app's messages for @qatjs/core/i18n in a test: its dev request for a locale's catalog
 * (`/@qatjs/i18n/en.json`) is answered with these compiled messages (`qatjs test` does this from
 * locales/). Call it before a component that reads `t()` is imported.
 * @param {Record<string, Record<string, unknown>>} catalogs locale → compiled messages
 */
export function messages(catalogs) {
  // (explore answers the catalogs itself, from here: its runs never reach a server, 14 D)
  /** @type {any} */ (globalThis).__qat_test_catalogs = catalogs
  const real = globalThis.fetch
  globalThis.fetch = /** @type {typeof fetch} */ (
    (input, init) => {
      const m = /\/@qatjs\/i18n\/([\w-]+)\.json$/.exec(String(/** @type {any} */ (input)?.url ?? input))
      if (m && catalogs[m[1]]) return Promise.resolve(new Response(JSON.stringify({ locale: m[1], messages: catalogs[m[1]] }), { headers: { 'content-type': 'application/json' } }))
      return real(input, init)
    }
  )
}

/** a short CSS selector for `el` (an id, else its path of tags with :nth-of-type) */
export function selectorOf(/** @type {Element} */ el) {
  if (el.id) return `#${CSS.escape(el.id)}`
  const path = []
  for (let e = /** @type {Element | null} */ (el); e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
    if (e.id) {
      path.unshift(`#${CSS.escape(e.id)}`)
      break
    }
    const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e?.tagName) : []
    path.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : ''))
  }
  return path.join(' > ')
}

/** how a failure names an element: its tag, id and classes, its text, its graph id */
function describe(/** @type {Element} */ el) {
  const tag = el.tagName.toLowerCase() + (el.id ? `#${el.id}` : '') + [...el.classList].map((c) => `.${c}`).join('')
  const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ')
  const ids = idsOf?.(el) ?? []
  return `<${tag}>${text ? ` "${text.length > 40 ? text.slice(0, 39) + '…' : text}"` : ''}${ids.length ? ` (${ids.join(', ')})` : ''}`
}

/**
 * The elements a target names: a selector (`#total`, `.count`, `button.add`), a bound node's name in
 * the graph (`total` — a `ref` or a declared node: the graph ids that end in `.total` or hold
 * `.total<`), or an element
 * @param {string | Element} t
 * @returns {Element[]}
 */
export function resolveTarget(t) {
  if (typeof t !== 'string') return [t]
  if (/^[A-Za-z_$][\w$]*$/.test(t) && nodesOf) {
    const named = [...new Set(boundIds().filter((id) => id.endsWith(`.${t}`) || id.includes(`.${t}<`)).flatMap((id) => /** @type {any} */ (nodesOf)(id)))]
    if (named.length) return named
  }
  return [...document.querySelectorAll(t)]
}
/** every bound node's graph id currently in the document */
const boundIds = () => [...new Set([...document.body.querySelectorAll('*')].flatMap((el) => idsOf?.(el) ?? []))]

/**
 * What one action did.
 * @typedef {{ updated: Element[], effects: number, step: any, describe(): string }} Update
 */

/**
 * Mount `Comp` with `props` in the document; `options.mock` replaces each function of the objects
 * it names (`{ api }`) with one whose calls wait for `resolve('api.pay', value)` or `reject(…)`.
 * `Comp` may also be a function returning nodes (`() => <Cart />` in a .tsx test).
 * @param {any} Comp
 * @param {Record<string, unknown>} [props]
 * @param {{ mock?: Record<string, object> }} [options]
 */
export function render(Comp, props = {}, options = {}) {
  const host = document.createElement('div')
  host.setAttribute('data-qat-test', '')
  document.body.append(host)
  const t0 = performance.now()
  /** @type {any[]} */ const steps = []
  const url = location.href
  /** @type {Map<string, { resolve: (v: any) => void, reject: (e: any) => void }[]>} */ const pending = new Map()
  /** @type {(() => void)[]} */ const restore = []
  // (the mocked API: each call a promise the test settles)
  const replace = (/** @type {any} */ obj, /** @type {string} */ name, depth = 0) => {
    if (!obj || typeof obj !== 'object' || depth > 4) return
    for (const k of Object.keys(obj)) {
      const v = obj[k]
      const id = `${name}.${k}`
      if (typeof v === 'function') {
        obj[k] = () => new Promise((resolve, reject) => pending.set(id, [...(pending.get(id) ?? []), { resolve, reject }]))
        restore.push(() => (obj[k] = v))
      } else replace(v, id, depth + 1)
    }
  }
  for (const [name, obj] of Object.entries(options.mock ?? {})) replace(obj, name)

  // (a form control's value and checked are properties: no mutation record says a binding wrote them)
  /** @type {Map<Element, string>} */ let controls = new Map()
  const controlState = () => new Map([...document.body.querySelectorAll('input, textarea, select')].map((e) => [e, `${/** @type {HTMLInputElement} */ (e).value}\u0000${/** @type {HTMLInputElement} */ (e).checked}`]))
  // (the records a delivery hands the callback while the test awaits are kept, not lost)
  /** @type {MutationRecord[]} */ const delivered = []
  const observer = new MutationObserver((records) => void delivered.push(...records))
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
  const before = runs.n
  // (a component, or a function that renders by itself — `() => <Cart />` — which component() runs alike)
  const dispose = mount(() => component(Comp, props), host)
  observer.takeRecords()
  delivered.length = 0
  controls = controlState()
  const mounted = { effects: runs.n - before }

  /** the elements the records since the last measure changed (`typed`: the control the user's own input changed) */
  const changed = (/** @type {Element | null} */ typed = null) => {
    const set = new Set()
    for (const r of [...delivered.splice(0), ...observer.takeRecords()]) {
      const el = r.type === 'characterData' ? r.target.parentElement : /** @type {Element} */ (r.target)
      if (el && el.isConnected && el !== document.body && el.nodeType === 1) set.add(el)
    }
    const now = controlState()
    for (const [e, v] of now) if (controls.has(e) && controls.get(e) !== v && e !== typed) set.add(e)
    controls = now
    return /** @type {Element[]} */ ([...set])
  }
  /** run `fn`, measure what it changed, record `step` */
  const measure = (/** @type {() => void} */ fn, /** @type {any} */ step, /** @type {Element | null} */ typed = null) => {
    changed()
    const n = runs.n
    fn()
    /** @type {Update} */ const u = { updated: changed(typed), effects: runs.n - n, step, describe: () => u.updated.map(describe).join('\n') }
    if (step) steps.push({ at: Math.round(performance.now() - t0), ...step })
    assertRules()
    return withTarget(u)
  }
  /** after an async settle: what changed since the last measure (`fresh`: forget what changed before it) */
  const settle = async (/** @type {any} */ step, fresh = true) => {
    const n = runs.n
    if (fresh) changed()
    for (let i = 0; i < 3; i++) await flush()
    /** @type {Update} */ const u = { updated: changed(), effects: runs.n - n, step, describe: () => u.updated.map(describe).join('\n') }
    if (step) steps.push({ at: Math.round(performance.now() - t0), ...step })
    assertRules()
    return withTarget(u)
  }
  const one = (/** @type {string | Element} */ t) => {
    const [el] = resolveTarget(t)
    if (!el) throw new Error(`qat/test: nothing matches ${typeof t === 'string' ? t : describe(t)}`)
    return /** @type {HTMLElement} */ (el)
  }
  const event = (/** @type {string | Element} */ t, /** @type {string} */ type, /** @type {(el: HTMLElement) => void} */ fire, /** @type {Record<string, unknown>} */ extra = {}) => {
    const el = one(t)
    // (a control's own value or checked, changed by the user's action on it, is not an update)
    return measure(() => fire(el), { kind: 'event', event: type, target: selectorOf(el), ...extra }, /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) ? el : null)
  }

  const r = {
    host,
    /** effects that ran while it mounted */
    mounted,
    q: (/** @type {string} */ s) => /** @type {HTMLElement} */ (document.body.querySelector(s)),
    all: (/** @type {string} */ s) => /** @type {HTMLElement[]} */ ([...document.body.querySelectorAll(s)]),
    click: (/** @type {string | Element} */ t) => event(t, 'click', (el) => el.click()),
    input: (/** @type {string | Element} */ t, /** @type {string} */ value) =>
      event(t, 'input', (el) => ((/** @type {HTMLInputElement} */ (el).value = value), el.dispatchEvent(new Event('input', { bubbles: true })))),
    change: (/** @type {string | Element} */ t, /** @type {string | boolean} */ value) =>
      event(t, 'change', (el) => {
        const i = /** @type {HTMLInputElement} */ (el)
        if (typeof value === 'boolean') i.checked = value
        else i.value = value
        el.dispatchEvent(new Event('change', { bubbles: true }))
      }),
    keydown: (/** @type {string | Element} */ t, /** @type {string} */ key, /** @type {KeyboardEventInit} */ init = {}) =>
      event(t, 'keydown', (el) => el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })), { key }),
    focus: (/** @type {string | Element} */ t) => event(t, 'focus', (el) => el.focus()),
    submit: (/** @type {string | Element} */ t) => event(t, 'submit', (el) => el.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))),
    /** any change of state the test makes itself (`r.act(() => cart.add(item))`) */
    act: (/** @type {() => void} */ fn) => measure(fn, null),
    /** what async work (a handler's await, a timer) changed since the last action */
    settle: () => settle(null),
    /** the mocked calls waiting for an answer, by name */
    pending: () => [...pending].flatMap(([k, v]) => v.map(() => k)),
    /** answer the oldest waiting call of `name` with `value` */
    resolve: (/** @type {string} */ name, /** @type {unknown} */ value) => answer(name, 'ok', value),
    /** fail the oldest waiting call of `name` with `error` */
    reject: (/** @type {string} */ name, /** @type {unknown} */ error) => answer(name, 'error', error),
    /** go to `path` with the app's router */
    navigate: async (/** @type {string} */ path) => {
      const { navigate } = await import('@qatjs/router')
      changed()
      await navigate(path)
      return settle({ kind: 'navigate', url: path, via: 'code' }, false)
    },
    /** dispose it: what its cleanups changed */
    unmount: () => {
      const u = measure(() => dispose(), { kind: 'unmount' })
      observer.disconnect()
      host.remove()
      for (const f of restore) f()
      return u
    },
    /** the actions so far, as a replayable sequence (v1: qatjs replay, qatjs repro) */
    sequence: () => ({ $schema: 'https://qat.dev/schema/sequence/v1.json', version: 1, start: null, url, steps: structuredClone(steps), expect: {} }),
  }
  const answer = async (/** @type {string} */ name, /** @type {'ok' | 'error'} */ outcome, /** @type {unknown} */ v) => {
    const q = pending.get(name)
    if (!q?.length) throw new Error(`qat/test: no call of ${name} is waiting (waiting: ${r.pending().join(', ') || 'none'})`)
    const p = /** @type {{ resolve: (v: any) => void, reject: (e: any) => void }} */ (q.shift())
    changed()
    if (outcome === 'ok') p.resolve(v)
    else p.reject(v)
    return settle({ kind: 'response', load: name, outcome }, false)
  }
  /** (an update keeps the rendered component, so toUpdate resolves names in its document) */
  const withTarget = (/** @type {Update} */ u) => Object.defineProperty(u, 'rendered', { value: r, enumerable: false })
  return r
}

expect.extend({
  /**
   * The action updated exactly these nodes (selectors, names in the graph, elements): no more, no fewer
   * @param {Update} received @param {(string | Element)[]} expected
   */
  toUpdate(received, expected) {
    const want = new Set(expected.flatMap((t) => resolveTarget(t)))
    const got = new Set(received.updated)
    const extra = [...got].filter((e) => !want.has(e))
    const missing = [...want].filter((e) => !got.has(e))
    const unmatched = expected.filter((t) => !resolveTarget(t).length)
    const pass = !extra.length && !missing.length && !unmatched.length
    return {
      pass,
      message: () =>
        pass
          ? `expected the action not to update exactly ${expected.join(', ')}`
          : [
              `expected the action to update exactly ${expected.map(String).join(', ')}`,
              ...(extra.length ? ['updated, not expected:', ...extra.map((e) => '  + ' + describe(e))] : []),
              ...(missing.length ? ['expected, not updated:', ...missing.map((e) => '  - ' + describe(e))] : []),
              ...(unmatched.length ? ['matching nothing:', ...unmatched.map((t) => '  ? ' + String(t))] : []),
              `(r.sequence() replays the actions with qatjs replay)`,
            ].join('\n'),
    }
  },
  /**
   * The action ran `n` effects (and watch callbacks)
   * @param {Update} received @param {number} n
   */
  toRunEffects(received, n) {
    const pass = received.effects === n
    return { pass, message: () => `expected ${n} effect run${n === 1 ? '' : 's'}, got ${received.effects}` }
  },
})

/** a domain member as a value (`'a'` → 'a', `true`, `3`, `null`); a kind (number, string, non-null, …) is no single value */
const memberValue = (/** @type {string} */ m) => {
  if (m === 'true' || m === 'false') return { v: m === 'true' }
  if (m === 'null') return { v: null }
  if (/^-?\d/.test(m)) return { v: Number(m) }
  if (/^['"`]/.test(m)) return { v: m.slice(1, -1) }
  return null
}

/** the page as a golden snapshot keeps it: no generated ids, no scope attributes, no markers */
export function normalize(/** @type {string} */ html) {
  return html
    .replace(/<!---->/g, '')
    .replace(/ q-\w+(="")?/g, '')
    .replace(/ data-qat-test=""/g, '')
    .replace(/\b([a-z][a-z-]*)-\d+\b/g, (m, p) => (/^(ui|aria|data|grid|col|row|h)$/.test(p) ? m : `${p}-#`))
    .replace(/></g, '>\n<')
}

/**
 * Golden state tests (9c B3, additions §6.4): the component's reachable states from the program
 * graph's value domains — each `state` whose domain is finite (a boolean, a union's members, null),
 * and each mocked call (`mock`) as pending, answered and failed — combined up to `limit` (64; a
 * warning above it), each rendered and its DOM held to a snapshot named by the state that made it
 * (`vitest -u` accepts a change). `states: [{ open: true }]` adds combinations by signal name.
 * Run it inside a test.
 * @param {any} Comp
 * @param {{ props?: Record<string, unknown>, states?: 'auto' | Record<string, unknown>[], extra?: Record<string, unknown>[], limit?: number, mock?: Record<string, object>, answers?: Record<string, unknown>, name?: string }} [o]
 */
export async function golden(Comp, o = {}) {
  if (!devtools) throw new Error('golden(): @qatjs/devtools is not installed (qat/test reads the states it registers)')
  const name = o.name ?? Comp.qatId?.split('#')[1] ?? Comp.name ?? 'component'
  // the first render: the component's own instance and the signals it registered
  const before = new Set(devtools.snapshot().instances.map((/** @type {any} */ i) => `${i.component}#${i.n}`))
  const first = render(Comp, o.props ?? {}, { mock: o.mock })
  await flush()
  const own = devtools.snapshot().instances.find((/** @type {any} */ i) => !before.has(`${i.component}#${i.n}`))
  first.unmount()
  // the dimensions: each state signal with a finite domain, by its name in the component (a
  // component with no state registers no instance: its one state is its render)
  /** @type {{ id: string, key: string, values: unknown[] }[]} */ const dims = []
  for (const id of Object.keys(own?.signals ?? {})) {
    const n = graphs.get(id)
    if (n?.kind !== 'state' || !Array.isArray(n.domain)) continue
    const values = n.domain.map(memberValue)
    if (values.some((x) => x === null)) continue
    dims.push({ id, key: id.slice(id.lastIndexOf('.') + 1), values: values.map((x) => /** @type {{ v: unknown }} */ (x).v) })
  }
  // the props it was not given whose declared type is finite (a tone, a size, a flag): their values too
  // (a component compiled for a test carries its graph id; else the latest of its name)
  const compId = Comp.qatId ?? [...graphs.keys()].reverse().find((k) => graphs.get(k)?.kind === 'component' && k.endsWith(`#${Comp.name}`))
  const given = o.props ?? {}
  if (compId)
    for (const [k, n] of graphs)
      if (n.kind === 'prop' && k.startsWith(`${compId}.`) && Array.isArray(n.domain)) {
        const key = k.slice(compId.length + 1)
        const values = n.domain.map(memberValue)
        if (key in given || values.some((x) => x === null)) continue
        dims.push({ id: '', key: `prop:${key}`, values: values.map((x) => /** @type {{ v: unknown }} */ (x).v).map((v) => (v === null ? undefined : v)) })
      }
  const calls = Object.entries(o.mock ?? {}).flatMap(([k, obj]) => Object.keys(obj).filter((f) => typeof (/** @type {any} */ (obj))[f] === 'function').map((f) => `${k}.${f}`))
  for (const c of calls) dims.push({ id: '', key: c, values: ['pending', 'ready', 'error'] })
  // every combination, in order, up to the limit
  const limit = o.limit ?? 64
  const total = dims.reduce((n, d) => n * d.values.length, 1)
  if (total > limit) console.warn(`golden(): ${name} has ${total} state combinations; the first ${limit} are tested (golden(…, { limit }))`)
  /** @type {Record<string, unknown>[]} */ const combos = []
  for (let i = 0; i < Math.min(total, limit); i++) {
    /** @type {Record<string, unknown>} */ const c = {}
    let rest = i
    for (const d of dims) (c[d.key] = d.values[rest % d.values.length]), (rest = Math.floor(rest / d.values.length))
    combos.push(c)
  }
  for (const c of o.states === 'auto' || !o.states ? (o.extra ?? []) : o.states) combos.push(c)
  if (!combos.length) combos.push({})
  // each one rendered on its own, its state set through the devtools, its DOM held to the snapshot
  const results = []
  for (const state of combos) {
    /** @type {Record<string, unknown>} */ const props = { ...given }
    for (const [k, v] of Object.entries(state)) if (k.startsWith('prop:') && v !== undefined) props[k.slice(5)] = v
    const r = render(Comp, props, { mock: o.mock })
    await flush()
    const inst = own && devtools.snapshot().instances.filter((/** @type {any} */ i) => i.component === own.component).at(-1)
    for (const d of dims)
      if (d.id && d.key in state) await devtools.restore(devtools.patch(d.id, state[d.key], { instance: inst?.n ?? 0 }))
      else if (!d.id && !d.key.startsWith('prop:') && d.key in state && state[d.key] !== 'pending' && r.pending().includes(d.key)) await (state[d.key] === 'ready' ? r.resolve(d.key, o.answers?.[d.key]) : r.reject(d.key, new Error('golden')).catch(() => {}))
    await flush()
    const label = `${name} ${JSON.stringify(state)}`
    const html = normalize(r.host.innerHTML)
    expect(html, label).toMatchSnapshot(label)
    results.push({ state, html })
    r.unmount()
  }
  if (compId ?? own) index(compId ?? own.component, combos.length)
  return { states: results.map((x) => x.state), count: results.length, dimensions: dims.map((d) => d.key) }
}

/** the golden index (node_modules/.qat/golden.json): component → its test, its snapshot file, how many states — what the editor's CodeLens reads */
function index(/** @type {string} */ component, /** @type {number} */ count) {
  try {
    const st = /** @type {any} */ (expect.getState())
    const test = st.testPath
    if (!test || typeof process === 'undefined') return
    // (several test files write it at once: read what parses, write whole — a temporary file
    // renamed over it — and never let a failure here fail a test)
    import('node:fs')
      .then(({ existsSync, mkdirSync, readFileSync, renameSync, writeFileSync }) => {
        const dir = `${process.cwd()}/node_modules/.qat`
        const file = `${dir}/golden.json`
        mkdirSync(dir, { recursive: true })
        let all = {}
        try {
          if (existsSync(file)) all = JSON.parse(readFileSync(file, 'utf8'))
        } catch {}
        /** @type {any} */ (all)[component] = { test, snapshot: test.replace(/([^/]+)$/, '__snapshots__/$1.snap'), states: count }
        const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`
        writeFileSync(tmp, JSON.stringify(all, null, 2) + '\n')
        renameSync(tmp, file)
      })
      .catch(() => {})
  } catch {}
}
