// SPDX-License-Identifier: MIT
// The devtools panel (Phase 8 B5): eight tabs over the program graph and the page's agent (Sync: 12 B1). The same
// code renders in the drawer (`qatjs dev --devtools`, in the page) and in the browser extension's
// DevTools panel; only the bridge differs (bridge.js). Plain DOM, no framework: the panel must not
// show up in the app it inspects (its listeners and timers have no owner, so the agent does not
// count them; its DOM is not written through the runtime's renderer).
import { budgetTable, chunkTable, failingConstraint, federationMap, joinExplain, joinSignals, loadGraph, reportSizes, routeTable, samplePath, signalGraph, spanOf } from './model.js'

/**
 * @typedef {{
 *   kind: 'page' | 'extension',
 *   call: (method: string, ...args: any[]) => Promise<any>,
 *   explain: (target?: any) => Promise<any>,
 *   get: (path: string) => Promise<any | null>,
 *   pick?: () => Promise<Element | null>,
 * }} Bridge
 *   what the panel talks to: the agent's methods (JSON), an element's explanation (in the page an
 *   Element or a selector; in the extension the Elements panel's selection when none is given),
 *   JSON from the page's origin, and (in the page) an element picker
 */

export const TABS = /** @type {const} */ (['signals', 'explain', 'resources', 'stores', 'loads', 'sync', 'federation', 'routes'])
const TITLES = { signals: 'Signals', explain: 'Explain', resources: 'Resources', stores: 'Stores', loads: 'Loads', sync: 'Sync', federation: 'Federation', routes: 'Routes' }

/** @type {(() => Promise<any[] | null>) | null} */ let budgetSource = null
/**
 * The seam for `qatjs budget` (additions §6.3): a function returning the per-route rows
 * (`{ route, build, limit, lcp, inp, target, status }[]`). Until one is set the Routes tab asks the
 * dev server's `/@qatjs/budget`, then falls back to the build numbers alone.
 */
export function setBudgetSource(/** @type {(() => Promise<any[] | null>) | null} */ fn) {
  budgetSource = fn
}

/** an element: `h('td', { class: 'x' }, 'text', child)` */
function h(/** @type {string} */ tag, /** @type {Record<string, any> | null} */ attrs = null, /** @type {any[]} */ ...children) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs ?? {}))
    if (v == null || v === false) continue
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (k === 'value') /** @type {any} */ (el).value = v
    else el.setAttribute(k, v === true ? '' : String(v))
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c))
  return el
}
const json = (/** @type {any} */ v) => {
  if (v === undefined) return 'undefined'
  try {
    const s = JSON.stringify(v)
    return s.length > 120 ? s.slice(0, 117) + '…' : s
  } catch {
    return String(v)
  }
}
const kB = (/** @type {number | null | undefined} */ n) => (n == null ? '—' : (n / 1000).toFixed(1) + ' kB')
const ms = (/** @type {number | null | undefined} */ n) => (n == null ? '—' : n < 1000 ? Math.round(n) + ' ms' : (n / 1000).toFixed(1) + ' s')
/** a time of day, to the tenth of a second (an action log entry's `t`) */
const clock = (/** @type {number} */ t) => {
  const d = new Date(t)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}.${Math.floor(d.getMilliseconds() / 100)}`
}
/** a graph id, its file dimmed: `src/stores/cart.js#` + `cart.items` (the text stays the whole id) */
const gid = (/** @type {string | null | undefined} */ id) => {
  if (!id) return ''
  const i = id.indexOf('#')
  return i < 0 ? id : h('span', { title: id }, h('span', { class: 'muted' }, id.slice(0, i + 1)), id.slice(i + 1))
}
const table = (/** @type {string[]} */ head, /** @type {any[][]} */ rows, /** @type {string} */ name) =>
  h('table', { 'data-table': name }, h('thead', null, h('tr', null, head.map((x) => h('th', null, x)))), h('tbody', null, rows.map((r) => h('tr', { 'data-row': String(r[0] instanceof Node ? r[0].textContent : r[0]) }, r.map((c) => h('td', null, c))))))
const note = (/** @type {string} */ text) => h('p', { class: 'note' }, text)
/** what each section was left as (open or shut), by key: kept across the panel's refreshes */
const sections = new Map()
/**
 * A collapsible section: open unless `shut` (or as it was left). The state is taken on the click,
 * before the panel's next refresh rebuilds it (a `toggle` event comes a task later, too late).
 */
function group(/** @type {string} */ key, /** @type {HTMLElement} */ summary, /** @type {any} */ body, shut = false) {
  const d = /** @type {HTMLDetailsElement} */ (h('details', { class: 'group', 'data-group': key, open: sections.has(key) ? sections.get(key) : !shut }, summary, body))
  summary.addEventListener('click', () => sections.set(key, !d.open))
  return d
}
/** a time-travel frame: the action that made it (the start: none) and each value it changed */
const frameView = (/** @type {any} */ fr) => {
  const e = fr.entry
  return h(
    'div',
    { 'data-frame': String(fr.i) },
    h('p', { class: 'note' }, e ? `after: ${e.from ?? 'a write'}${e.target ? ` on ${e.target}` : ''}${e.handler ? ` → ${e.handler}` : ''} wrote ${e.signal}` : 'the start: the state when the panel opened'),
    fr.changes.length ? table(['changed', 'before', 'after'], fr.changes.map((/** @type {any} */ c) => [gid(c.id), json(c.before), json(c.after)]), 'frame-changes') : fr.i ? note('no value differs from the frame before') : null,
  )
}

export const STYLE = `
.qd { all: initial; }
.qd {
  --bg: #15161c; --surface: #1c1e26; --raise: #232632; --line: #2a2d3a; --fg: #d8dbe3; --muted: #8a90a2; --dim: #5d6273;
  --accent: #7aa2f7; --ok: #9ece6a; --warn: #e0af68; --bad: #f7768e; --link: #7dcfff; --mark: #33406b;
  --ui: system-ui, -apple-system, "Segoe UI", sans-serif; --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  display: flex; flex-direction: column; height: 100%; font: 12px/1.5 var(--mono); color: var(--fg); background: var(--bg); color-scheme: dark;
}
.qd nav { display: flex; gap: 2px; padding: 0 8px; flex: none; align-items: stretch; background: var(--surface); border-bottom: 1px solid var(--line); font-family: var(--ui); overflow-x: auto; }
.qd nav button { all: unset; cursor: pointer; padding: 8px 11px; color: var(--muted); border-bottom: 2px solid transparent; font: 500 12px var(--ui); white-space: nowrap; }
.qd nav button:hover { color: var(--fg); }
.qd nav button[aria-selected=true] { color: var(--fg); border-color: var(--accent); }
.qd nav button:focus-visible { outline: 1px solid var(--accent); outline-offset: -3px; }
.qd nav .info { margin-left: auto; align-self: center; color: var(--dim); font: 11px var(--ui); white-space: nowrap; padding-left: 12px; }
.qd main { overflow: auto; padding: 10px 14px 16px; flex: 1; }
.qd table { border-collapse: collapse; width: 100%; margin: 4px 0 12px; }
.qd th { position: sticky; top: -10px; z-index: 1; background: var(--bg); text-align: left; color: var(--dim); font: 500 10.5px var(--ui); letter-spacing: .04em; text-transform: uppercase; border-bottom: 1px solid var(--line); padding: 4px 8px; }
.qd td { border-bottom: 1px solid var(--line); padding: 3px 8px; vertical-align: top; word-break: break-word; }
.qd tbody tr:hover td { background: var(--surface); }
.qd h3 { font: 600 12px var(--ui); color: var(--fg); margin: 12px 0 6px; }
.qd h3:first-child { margin-top: 2px; }
.qd .note { color: var(--muted); margin: 4px 0; font-family: var(--ui); }
.qd .muted { color: var(--dim); }
.qd .pad { padding: 0 10px 6px; }
.qd .warn { color: var(--warn); }
.qd .bad { color: var(--bad); }
.qd .ok { color: var(--ok); }
.qd .changed { background: var(--mark); color: #fff; padding: 0 3px; border-radius: 2px; }
.qd .tag { display: inline-block; padding: 0 5px; border-radius: 8px; background: var(--raise); color: var(--muted); margin-left: 6px; font: 10.5px/16px var(--ui); }
.qd .tag.cold { color: #8fb8de; background: #1f3044; } .qd .tag.large { color: #e0b48a; background: #3d2b1c; }
.qd .tag.loading { color: var(--warn); background: #3a3020; } .qd .tag.error { color: var(--bad); background: #3d2028; } .qd .tag.data { color: var(--ok); background: #25331e; }
.qd .span { color: var(--link); }
.qd button.act, .qd input, .qd textarea { font: inherit; background: var(--raise); color: var(--fg); border: 1px solid var(--line); border-radius: 4px; padding: 3px 7px; }
.qd button.act { cursor: pointer; font-family: var(--ui); } .qd button.act:hover { border-color: var(--accent); }
.qd input:focus, .qd textarea:focus { outline: none; border-color: var(--accent); }
.qd .tools { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin: 0 0 8px; font-family: var(--ui); color: var(--muted); }
.qd .tools label { display: inline-flex; gap: 5px; align-items: center; cursor: pointer; }
.qd details.group { border: 1px solid var(--line); border-radius: 6px; margin: 0 0 8px; background: var(--surface); }
.qd details.group > summary { cursor: pointer; list-style: none; padding: 6px 10px; display: flex; gap: 8px; align-items: baseline; font: 600 12px var(--ui); }
.qd details.group > summary::-webkit-details-marker { display: none; }
.qd details.group > summary::before { content: '▸'; color: var(--dim); width: 10px; }
.qd details.group[open] > summary::before { content: '▾'; }
.qd details.group > summary .count { color: var(--dim); font-weight: 400; }
.qd details.group > summary .span { font: 11px var(--mono); margin-left: auto; }
.qd details.group > table { margin: 0; } .qd details.group th { top: -10px; background: var(--surface); }
/* (the action log: a time of day fits its column) */
.qd table[data-table=actions] { table-layout: fixed; }
.qd table[data-table=actions] th:nth-child(1) { width: 92px; } .qd table[data-table=actions] th:nth-child(2) { width: 19%; }
.qd table[data-table=actions] th:nth-child(3) { width: 27%; } .qd table[data-table=actions] th:nth-child(4) { width: 72px; }
.qd table[data-table=actions] th:nth-child(5) { width: 14%; } .qd table[data-table=actions] td:first-child { white-space: nowrap; color: var(--muted); }
/* (the signal tables of every group share their columns) */
.qd table[data-table=signals] { table-layout: fixed; }
.qd .stored { color: #6b7088; font-style: italic; }
.qd table[data-table=signals] th:nth-child(1) { width: 17%; } .qd table[data-table=signals] th:nth-child(2) { width: 9%; }
.qd table[data-table=signals] th:nth-child(3) { width: 24%; } .qd table[data-table=signals] th:nth-child(4) { width: 9%; }
.qd table[data-table=signals] th:nth-child(5) { width: 23%; } .qd table[data-table=signals] th:nth-child(6) { width: 18%; }
.qd ul.tree { list-style: none; padding-left: 14px; margin: 2px 0; border-left: 1px solid var(--line); }
.qd ul.tree > li { margin: 2px 0; }
.qd .why { padding: 6px 8px; background: #2a2330; border-left: 3px solid var(--bad); margin: 6px 0; }
.qd .graph { padding: 4px 10px 10px; }
.qd .legend { display: flex; flex-wrap: wrap; gap: 14px; font: 11px var(--ui); color: var(--muted); margin: 2px 0 6px; }
.qd .legend i { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 5px; vertical-align: -1px; }
.qd svg.sg { width: 100%; height: auto; display: block; }
.qd svg.sg text { fill: var(--fg); font: 11.5px var(--mono); }
.qd svg.sg text.head { fill: var(--dim); font: 600 10.5px var(--ui); letter-spacing: .06em; }
.qd svg.sg .node rect { fill: var(--raise); stroke: var(--line); }
.qd svg.sg .node rect.bar { fill: var(--k); stroke: none; }
.qd svg.sg .node .kind { fill: var(--k); }
.qd svg.sg .node .badge { fill: var(--dim); font-size: 10.5px; }
.qd svg.sg .node.cold text { fill: var(--muted); } .qd svg.sg .node.cold .badge { fill: #8fb8de; }
.qd svg.sg .node { cursor: default; transition: opacity .12s; }
.qd svg.sg .node:hover rect:not(.bar) { stroke: var(--k); }
.qd svg.sg .edge { fill: none; stroke: #3a3f52; stroke-width: 1.3; transition: opacity .12s; }
.qd svg.sg.hot .node:not(.on), .qd svg.sg.hot .edge:not(.on) { opacity: .18; }
.qd svg.sg.hot .edge.on { stroke: var(--accent); stroke-width: 1.8; }
.qd svg.sg.hot .node.on rect:not(.bar) { stroke: var(--k); }
`

/**
 * Mount the panel into `host` (a shadow root or an element of the extension's page).
 * @param {ShadowRoot | HTMLElement} host @param {Bridge} bridge
 * @param {{ tab?: string, interval?: number }} [o]
 */
export function mountPanel(host, bridge, { tab = 'explain', interval = 1000 } = {}) {
  const style = h('style', null, STYLE)
  const info = h('span', { class: 'info' })
  const nav = h('nav', { role: 'tablist' }, TABS.map((t) => h('button', { role: 'tab', 'data-tab': t, 'aria-selected': String(t === tab), onclick: () => show(t) }, TITLES[t])), info)
  const main = h('main', { 'data-panel': tab })
  const root = h('div', { class: 'qd', 'data-qat-devtools': '' }, nav, main)
  host.append(style, root)

  /** @type {{ graph: any, from: string | null, at: number, status: any }} */ const state = { graph: null, from: null, at: 0, status: null }
  let current = tab
  let busy = false
  let stopped = false
  /** @type {any} the element explained last (refreshed live) */ let explained = undefined
  /** @type {Record<string, any>} what a tab keeps between refreshes */ const keep = {}

  async function status() {
    state.status = await bridge.call('status')
    return state.status
  }
  /** the program graph, loaded when the panel first needs it, again when it may have changed */
  async function graph(force = false) {
    if (state.graph && !force && Date.now() - state.at < 3000) return state.graph
    const st = state.status ?? (await status())
    const dev = String(st?.graph ?? '').includes('.qat')
    const route = (await bridge.call('route').catch(() => null))?.path ?? null
    try {
      const r = await loadGraph(bridge.get, { dev, route })
      Object.assign(state, r, { at: Date.now() })
    } catch (e) {
      state.from = 'unreadable: ' + String(/** @type {any} */ (e)?.message ?? e)
    }
    return state.graph
  }

  function show(/** @type {string} */ t) {
    current = t
    for (const b of nav.querySelectorAll('button')) b.setAttribute('aria-selected', String(b.dataset.tab === t))
    main.dataset.panel = t
    main.replaceChildren(note('…'))
    keep.scroll = 0
    render(true)
  }

  async function render(first = false) {
    if (busy || stopped) return
    // (not while someone types into the panel)
    const active = /** @type {any} */ (host).activeElement ?? document.activeElement
    if (!first && active && root.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return
    busy = true
    try {
      const st = await status()
      info.textContent = `${st.instances} instances · ${st.resources} resources${st.warnings ? ` · ${st.warnings} warnings` : ''} · log: ${st.devtools}${state.from ? ' · graph: ' + state.from : ''}`
      const t = current
      const view = await /** @type {any} */ (views)[t](first)
      if (t !== current || !view) return
      const top = main.scrollTop
      main.replaceChildren(view)
      main.scrollTop = top
      main.dataset.ready = t
    } catch (e) {
      main.replaceChildren(h('p', { class: 'bad' }, String(/** @type {any} */ (e)?.stack ?? e)))
    } finally {
      busy = false
    }
  }

  const views = {
    // ---------------------------------------------------------------- Signals
    async signals() {
      const [raw, g] = await Promise.all([bridge.call('signals'), graph()])
      const list = joinSignals(g, raw)
      const q = String(keep.find ?? '').toLowerCase()
      const shown = list.filter((/** @type {any} */ s) => (!keep.hideCold || !s.cold) && (!q || s.name.toLowerCase().includes(q)))
      // (grouped: stores and module signals; each component instance; the load cache, one row per key)
      /** @type {Map<string, { title: string, span?: string, rows: any[] }>} */ const groups = new Map()
      const byKey = (/** @type {string} */ key, /** @type {string} */ title, /** @type {string} */ span = '') => {
        let gr = groups.get(key)
        if (!gr) groups.set(key, (gr = { title, span, rows: [] }))
        return gr
      }
      /** @type {Map<string, any>} */ const loads = new Map()
      for (const s of shown) {
        const m = /^load (.*) \.(data|error|loading)$/.exec(s.name)
        if (m) {
          let l = loads.get(m[1])
          if (!l) loads.set(m[1], (l = { key: m[1], subscribers: 0, cold: true }))
          l[m[2]] = s
          l.subscribers += s.subscribers
          l.cold &&= s.cold
        } else if (s.component) byKey(`${s.component.id}#${s.instance}`, `${s.component.component}${s.instance > 1 || list.some((/** @type {any} */ x) => x.component?.id === s.component.id && x.instance > 1) ? ' #' + s.instance : ''}`, `${s.component.file}:${s.component.line}`).rows.push(s)
        else byKey('', 'Stores and module signals').rows.push(s)
      }
      const name = (/** @type {any} */ s) => {
        const dot = s.name.lastIndexOf('.')
        return h('span', null, dot > 0 ? h('span', { class: 'muted' }, s.name.slice(0, dot + 1)) : null, dot > 0 ? s.name.slice(dot + 1) : s.name, s.cold ? h('span', { class: 'tag cold', title: 'nothing reads it now' }, 'cold') : null, s.large ? h('span', { class: 'tag large', title: `${s.size} bytes as JSON` }, 'large') : null)
      }
      const readers = (/** @type {any} */ s) => s.readers.map((/** @type {any} */ r) => h('div', null, `${r.kind}${r.name ? ' ' + r.name : ''}${r.component ? ' · ' + r.component.component : ''}`))
      const section = (/** @type {string} */ key, /** @type {any} */ title, /** @type {number | string} */ count, /** @type {string} */ span, /** @type {any} */ body, shut = false) => group(key, h('summary', null, title, h('span', { class: 'count' }, String(count)), span ? h('span', { class: 'span' }, span) : null), body, shut)
      const cold = list.filter((/** @type {any} */ s) => s.cold).length
      return h(
        'div',
        null,
        h(
          'div',
          { class: 'tools' },
          h('b', null, `Signals (${list.length})`),
          h('input', { type: 'search', placeholder: 'filter by name', 'data-input': 'find', value: keep.find ?? '', oninput: (/** @type {any} */ e) => ((keep.find = e.target.value), render(true).then(() => {
                    const i = /** @type {any} */ (root.querySelector('[data-input="find"]'))
                    i?.focus(), i?.setSelectionRange(i.value.length, i.value.length)
                  })) }),
          h('label', null, h('input', { type: 'checkbox', 'data-input': 'hide-cold', checked: !!keep.hideCold, onchange: (/** @type {any} */ e) => ((keep.hideCold = e.target.checked), render(true)) }), `hide cold (${cold})`),
        ),
        [...groups].map(([key, gr]) =>
          section(
            key || 'module',
            gr.title,
            gr.rows.length,
            gr.span ?? '',
            table(['signal', 'kind', 'value', 'subscribers', 'read by', 'source'], gr.rows.map((/** @type {any} */ s) => [name(s), s.kind, s.stored ? h('span', { class: 'stored' }, `in IndexedDB · ${s.size} B`) : json(s.value), String(s.subscribers), readers(s), h('span', { class: 'span' }, spanOf(g, s.id) ?? '')]), 'signals'),
          ),
        ),
        loads.size
          ? section(
              'loads',
              'Loads',
              loads.size,
              '',
              table(
                ['key', 'state', 'value', 'subscribers'],
                [...loads.values()].map((l) => {
                  const st = l.loading?.value === true ? 'loading' : l.error && l.error.value != null ? 'error' : 'data'
                  return [h('span', null, l.key, l.cold ? h('span', { class: 'tag cold', title: 'nothing reads it now' }, 'cold') : null), h('span', { class: `tag ${st}` }, st), json(st === 'error' ? l.error.value : l.data?.value), String(l.subscribers)]
                }),
                'signal-loads',
              ),
            )
          : null,
        shown.length ? null : note('No signal matches.'),
        section('graph', 'Graph', 'state → derived → read by', '', drawGraph(signalGraph(shown), keep), true),
      )
    },

    // ---------------------------------------------------------------- Explain
    async explain() {
      const g = await graph()
      const r = explained === undefined ? null : await bridge.explain(explained)
      const tree = joinExplain(g, r)
      const why = tree && failingConstraint(tree)
      const controls = h(
        'div',
        null,
        bridge.pick ? h('button', { class: 'act', 'data-action': 'pick', onclick: pick }, 'Pick an element') : h('button', { class: 'act', 'data-action': 'selected', onclick: () => ((explained = null), render()) }, 'Explain the selected element ($0)'),
        ' ',
        h('input', { placeholder: 'or a CSS selector, then Enter', 'data-input': 'selector', size: 32, onkeydown: (/** @type {KeyboardEvent} */ e) => e.key === 'Enter' && ((explained = /** @type {any} */ (e.target).value), render()) }),
      )
      if (!tree) return h('div', null, controls, note(explained === undefined ? 'Pick an element: what renders it, the signals bound to it, what they derive from, who wrote them last, and where in the source.' : 'Nothing rendered that element.'))
      const c = tree.component
      return h(
        'div',
        { 'data-explain': tree.element.selector ?? '' },
        controls,
        h('h3', null, tree.element.label, tree.element.disabled ? h('span', { class: 'tag' }, 'disabled') : null),
        c ? h('p', null, 'rendered by ', h('b', null, c.component), ' ', h('span', { class: 'span' }, `${c.file}:${c.line}`), c.owners?.length > 1 ? ` · in ${c.owners.slice(1).join(' › ')}` : '') : note('no component instance holds it'),
        why ? h('div', { class: 'why', 'data-why': '' }, `${tree.element.disabled ? 'disabled' : 'invalid'} because ${why.element} fails ${why.failing.join(', ')}: `, h('b', { 'data-validation-message': '' }, why.validationMessage), ` (${Object.entries(why.constraints).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')}; shown: ${json(why.message)})`) : null,
        tree.touched.length ? null : note('No effect has written to this element: it is static, or set once in setup.'),
        tree.touched.map((/** @type {any} */ t) =>
          h(
            'div',
            { 'data-binding': t.what },
            h('h3', null, `${t.what} = ${json(t.value)}`, ' ', h('span', { class: 'note' }, `written by an effect of ${t.effect?.component ?? '?'}`), t.binding ? h('span', { class: 'span' }, ` ${t.binding.id} ${t.binding.span ?? ''}`) : null),
            t.reads.length ? h('ul', { class: 'tree' }, t.reads.map(treeItem)) : note('reads nothing now'),
          ),
        ),
      )
    },

    // ---------------------------------------------------------------- Resources
    async resources() {
      const r = await bridge.call('resources')
      return h(
        'div',
        null,
        h('h3', null, `Open resources: `, h('span', { 'data-total': String(r.total) }, String(r.total))),
        r.warnings.map((/** @type {any} */ w) => h('p', { class: 'warn', 'data-warning': w.code }, `${w.code} ${w.file}:${w.line} — ${w.message}`)),
        r.owners.length ? null : note('No listener, timer, observer or socket created in a mount or an effect is open.'),
        r.owners.map((/** @type {any} */ o) =>
          h(
            'div',
            { 'data-owner': o.owner },
            h('h3', { class: o.mounted ? '' : 'bad' }, `${o.owner} — ${o.count}`, o.file ? h('span', { class: 'span' }, ` ${o.file}:${o.line}`) : null),
            table(['kind', 'what', 'created in', 'age'], o.resources.map((/** @type {any} */ x) => [x.kind, x.detail, x.where, ms(x.age)]), 'resources'),
          ),
        ),
      )
    },

    // ---------------------------------------------------------------- Stores
    async stores(first = false) {
      if (first) await bridge.call('record')
      const [s, frames, log] = await Promise.all([bridge.call('stores'), bridge.call('frames'), bridge.call('actions')])
      const at = keep.frame ?? frames.length - 1
      // (the frame shown: the action that made it and what it changed, its fields marked in the tables)
      const fr = frames.length > 1 ? await bridge.call('frame', at) : null
      const changed = new Set((fr?.changes ?? []).map((/** @type {any} */ c) => c.id))
      const mark = (/** @type {string} */ id, /** @type {any} */ v) => (changed.has(id) ? h('span', { class: 'changed', 'data-changed': id }, v) : v)
      return h(
        'div',
        null,
        h('p', { class: 'note' }, `action log: ${s.source}${s.source === 'local' ? ' (component state writes and store actions; @qatjs/devtools replaces it when the app has it)' : ''}`),
        s.stores.map((/** @type {any} */ st) =>
          group(
            'store:' + st.id,
            h('summary', null, gid(st.id), h('span', { class: 'count' }, `${Object.keys(st.state).length} ${Object.keys(st.state).length === 1 ? 'field' : 'fields'}`)),
            h(
              'div',
              { 'data-store': st.id },
            table(
              ['field', 'value', 'edit'],
              [
                ...Object.entries(st.state).map(([k, v]) => [k, mark(`${st.id}.${k}`, json(v)), editor(`${st.id}.${k}`, v)]),
                ...Object.entries(st.derived).map(([k, v]) => [k + ' (derived)', mark(`${st.id}.${k}`, json(v)), '']),
              ],
              'store',
            ),
            st.actions.length ? h('p', { class: 'note pad' }, 'actions: ' + st.actions.join(', ')) : null,
            ),
          ),
        ),
        h('h3', null, 'Time travel'),
        frames.length > 1
          ? h(
              'div',
              null,
              h('input', {
                type: 'range',
                min: 0,
                max: frames.length - 1,
                value: at,
                'data-input': 'travel',
                oninput: async (/** @type {Event} */ e) => {
                  keep.frame = Number(/** @type {any} */ (e.target).value)
                  await bridge.call('travel', keep.frame)
                },
                // (on release: the tables show the frame's values, what it changed is marked)
                onchange: async () => (await render(true), /** @type {any} */ (root.querySelector('[data-input="travel"]'))?.focus()),
              }),
              ` ${at} / ${frames.length - 1} `,
              h('button', { class: 'act', 'data-action': 'latest', onclick: async () => (await bridge.call('travel', frames.length - 1), (keep.frame = undefined), render(true)) }, 'latest'),
              fr ? frameView(fr) : null,
            )
          : note('Every action from now on gets a snapshot; move back and forth over them here.'),
        h('label', { class: 'note' }, 'load snapshot ', h('input', { type: 'file', accept: '.json,application/json', 'data-input': 'snapshot', onchange: loadSnapshot })),
        h('h3', null, `Action log (${log.length})`),
        table(['t', 'signal', 'handler', 'from', 'target', 'value'], log.slice(-50).reverse().map((/** @type {any} */ e) => [clock(e.t), gid(e.signal), gid(e.handler), e.from ?? '', e.target ?? '', json(e.value)]), 'actions'),
      )
    },

    // ---------------------------------------------------------------- Loads
    async loads() {
      const list = await bridge.call('loads')
      return h(
        'div',
        null,
        h('h3', null, `Load cache (${list.length} keys)`),
        list.length ? null : note('No keyed load yet (a load without `key` is its component’s own and is not cached).'),
        table(
          ['key', 'state', 'age', 'stale after', 'subscribers', 'data'],
          list.map((/** @type {any} */ e) => [e.key, h('span', { class: e.error ? 'bad' : e.pending ? 'warn' : e.isStale ? 'warn' : 'ok' }, e.error ? 'error: ' + e.error : e.pending ? (e.loading ? 'pending (loading)' : 'pending (revalidating)') : e.isStale ? 'stale' : 'fresh'), ms(e.age), ms(e.stale), e.subscribers ?? '—', json(e.data)]),
          'loads',
        ),
      )
    },

    // ---------------------------------------------------------------- Sync
    async sync() {
      const rooms = await bridge.call('sync')
      if (!rooms?.length) return note('This page opened no shared room (@qatjs/core/sync).')
      return h(
        'div',
        null,
        h('h3', null, `Rooms (${rooms.length})`),
        table(
          ['room', 'status', 'version', 'operations', 'pending', 'others here', 'this client'],
          rooms.map((/** @type {any} */ r) => [r.room, h('span', { class: r.status === 'open' ? 'ok' : r.status === 'offline' || r.status === 'connecting' ? 'warn' : 'bad' }, r.status), r.version, r.ops, r.pending, r.others, r.me]),
          'rooms',
        ),
        note('The relay passes operations; it never reads them. A room that is offline keeps its writes pending and merges them on reconnect.'),
      )
    },

    // ---------------------------------------------------------------- Federation
    async federation() {
      const [fed, g] = await Promise.all([bridge.call('federation'), graph()])
      const map = federationMap(g, fed)
      if (!map.remotes.length) return note('This page loaded no federation remotes.')
      return h(
        'div',
        null,
        h('h3', null, `Remotes (${map.remotes.length})`),
        table(['remote', 'mode', 'shared versions', 'framework', 'url', 'exposes'], map.remotes.map((r) => [r.name, h('span', { class: r.error ? 'bad' : '' }, r.mode), Object.entries(r.versions).map(([k, v]) => `${k}@${v ?? '?'}`).join(', ') || 'none shared', r.framework, r.url, r.exposes.join(', ')]), 'remotes'),
        map.remotes.map((r) =>
          h(
            'div',
            { 'data-remote': r.name },
            h('h3', null, r.name),
            r.usedBy.length ? table(['shell imports', 'expose', 'source'], r.usedBy.map((/** @type {any} */ u) => [u.from, u.expose, h('span', { class: 'span' }, u.span ?? '')]), 'used-by') : note('no shell node imports it (in the graph)'),
            r.scopes.length ? r.scopes.map((/** @type {any} */ s) => h('div', null, note(`scope ${s.scope}`), table(['specifier', 'resolves to'], s.entries.map((/** @type {any} */ x) => [x.from, x.to]), 'scope'))) : note('no import-map scope (it shares the shell’s versions)'),
          ),
        ),
        map.unknown.length ? note('in the graph, not loaded: ' + map.unknown.join(', ')) : null,
      )
    },

    // ---------------------------------------------------------------- Routes
    async routes() {
      const g = await graph(true)
      if (!g) return note('No program graph: run qatjs dev (.qat/graph.json) or qatjs compress (graph.json).')
      const report = (await bridge.get('/report.json')) ?? null
      const hasChunks = g.nodes.some((/** @type {any} */ n) => n.kind === 'chunk')
      const sizes = reportSizes(report)
      const rows = routeTable(g, sizes)
      /** @type {Record<string, any>} the dev server's production view of each route (dev only) */ const views = {}
      if (!hasChunks) await Promise.all(rows.map(async (r) => (views[r.path] = keep.views?.[r.path] ?? (await bridge.get(`/@qatjs/prod?path=${encodeURIComponent(samplePath(r.path))}`)))))
      keep.views = views
      const fetched = await budgetRows()
      const budget = budgetTable({ rows: fetched.rows, report, views })
      const field = fetched.field
      return h(
        'div',
        null,
        h('h3', null, `Routes (${rows.length})`),
        table(
          ['route', 'mode', 'renders', 'chunks', 'size'],
          rows.map((r) => {
            const v = views[r.path]
            const chunks = hasChunks ? r.set : (v?.files ?? []).map((/** @type {any} */ f) => `${f.name} ${kB(f.gzip)}`)
            return [r.path, r.mode ?? 'default', r.renders.map((x) => h('div', null, x.split('#')[1] ?? x)), chunks.map((/** @type {string} */ c) => h('div', null, c)), kB(hasChunks ? r.gzip : v?.gzip)]
          }),
          'routes',
        ),
        hasChunks
          ? h('div', null, h('h3', null, 'Chunks'), table(['chunk', 'size', 'modules', 'imports', 'routes'], chunkTable(g, sizes).map((c) => [c.name, kB(c.gzip), c.modules.join(', '), c.imports.join(', '), c.routes.join(', ')]), 'chunks'))
          : note('qatjs dev: each route’s chunks as qatjs compress would ship them (the production view); after a build the chunk table comes from graph.json'),
        h('h3', null, 'Budget'),
        note(`from ${budget.source}`),
        // (the field data: package.json#qat.vitals, D207)
        field && budget.source === 'qatjs budget' ? h('p', { class: 'note', 'data-field': field.source ?? '' }, field.source ? (field.error ? `field: — (${field.error})` : `field: ${field.samples} visit${field.samples === 1 ? '' : 's'} from ${field.source}`) : 'field: no endpoint (package.json#qat.vitals)') : null,
        ...(field?.warnings ?? []).map((/** @type {any} */ w) => h('p', { class: 'bad', 'data-warning': w.code }, `${w.code}: ${w.message}`)),
        table(['route', 'build', 'limit', 'p75 LCP', 'p75 INP', 'target', 'status'], budget.rows.map((r) => [r.route, kB(r.build), kB(r.limit), r.lcp == null ? '—' : ms(r.lcp), r.inp == null ? '—' : ms(r.inp), r.target ?? '—', h('span', { class: r.status === 'over' ? 'bad' : r.status === 'ok' ? 'ok' : '' }, r.status)]), 'budget'),
      )
    },
  }

  /**
   * the `qatjs budget` rows: the seam's function, else the dev server's endpoint, else none; with the
   * field data's source, visits, why it is missing and its warnings when the dev server says
   * @returns {Promise<{ rows: any[] | null, field: { source: string | null, samples: number, error: string | null, warnings: { code: string, message: string }[] } | null }>}
   */
  async function budgetRows() {
    try {
      if (budgetSource) return { rows: await budgetSource(), field: null }
      const r = await bridge.get('/@qatjs/budget')
      const rows = Array.isArray(r?.rows) ? r.rows : null
      return { rows, field: rows && 'source' in r ? { source: r.source ?? null, samples: r.samples ?? 0, error: r.error ?? null, warnings: r.warnings ?? [] } : null }
    } catch {
      return { rows: null, field: null }
    }
  }

  /** one node of the explain tree */
  function treeItem(/** @type {any} */ n) {
    return h(
      'li',
      { 'data-node': n.id ?? n.kind },
      h('b', null, n.label),
      h('span', { class: 'tag' }, n.kind),
      ' = ',
      json(n.value),
      n.span ? h('span', { class: 'span' }, ' ' + n.span) : null,
      n.subscribers != null ? h('span', { class: 'note' }, ` · ${n.subscribers} subscribers`) : null,
      n.lastWriter ? h('div', { class: 'note', 'data-last-writer': n.lastWriter.handler ?? '' }, `last written ${n.lastWriter.from ? 'on ' + n.lastWriter.from : ''}${n.lastWriter.target ? ' of ' + n.lastWriter.target : ''}${n.lastWriter.handler ? ' by ' + n.lastWriter.handler : ''} ${n.lastWriter.span ?? ''}`) : null,
      !n.lastWriter && n.writers?.length ? h('div', { class: 'note' }, 'may be written by ' + n.writers.map((/** @type {any} */ w) => `${w.id} ${w.span ?? ''}`).join(', ')) : null,
      n.constraint ? h('div', { class: n.failing ? 'bad' : 'ok', 'data-constraint': n.constraint.name }, `validationMessage: ${json(n.constraint.validationMessage)} · ${Object.entries(n.constraint.constraints).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')}`) : null,
      n.children?.length ? h('ul', { class: 'tree' }, n.children.map(treeItem)) : null,
    )
  }

  /** a value's editor: JSON, applied as a snapshot patch */
  function editor(/** @type {string} */ id, /** @type {any} */ v) {
    const input = h('input', { value: JSON.stringify(v), 'data-edit': id, size: 28 })
    const apply = async () => {
      try {
        await bridge.call('patch', id, JSON.parse(/** @type {any} */ (input).value))
        input.classList.remove('bad')
        render()
      } catch {
        input.classList.add('bad')
      }
    }
    input.addEventListener('keydown', (e) => /** @type {KeyboardEvent} */ (e).key === 'Enter' && apply())
    return h('span', null, input, ' ', h('button', { class: 'act', 'data-action': 'apply', onclick: apply }, 'apply'))
  }

  async function loadSnapshot(/** @type {Event} */ e) {
    const f = /** @type {any} */ (e.target).files?.[0]
    if (!f) return
    // (a file that is not a snapshot: said, not thrown where nobody sees it)
    try {
      await bridge.call('restore', JSON.parse(await f.text()))
    } catch (x) {
      alert(`${f.name} is not a snapshot: ${/** @type {Error} */ (x).message}`)
    }
    render()
  }

  async function pick() {
    const el = await bridge.pick?.()
    if (el) (explained = el), render()
  }

  const timer = setInterval(() => current !== 'routes' && current !== 'federation' && render(), interval)
  show(tab)
  return {
    root,
    show,
    refresh: () => render(),
    /** explain an element (in the page: an Element or a selector) */
    explain(/** @type {any} */ target) {
      explained = target
      show('explain')
    },
    destroy() {
      stopped = true
      clearInterval(timer)
      root.remove()
      style.remove()
    },
  }
}

/** the Signals graph: three columns (sources, derived, readers), an edge from each signal to its readers */
/** each kind's colour in the graph (and its legend) */
const KINDS = /** @type {const} */ ([
  ['state', '#7aa2f7'],
  ['store state', '#bb9af7'],
  ['derived', '#9ece6a'],
  ['dom', '#e0af68'],
  ['effect', '#7dcfff'],
])
const kindColor = (/** @type {string} */ k) => (/derived|computed/.test(k) ? '#9ece6a' : (KINDS.find(([n]) => n === k)?.[1] ?? '#8a90a2'))

/**
 * The signal graph: three columns (state → derived → read by), a box per node coloured by kind,
 * a curve per edge. Each column is ordered by where its sources sit (fewer crossings); hovering a
 * node lights what it reaches and what reaches it, and the light survives the panel's refresh.
 * @param {ReturnType<typeof signalGraph>} sg @param {Record<string, any>} keep
 */
function drawGraph(sg, keep) {
  const NS = 'http://www.w3.org/2000/svg'
  const el = (/** @type {string} */ tag, /** @type {Record<string, any>} */ a = {}, /** @type {any[]} */ ...kids) => {
    const e = document.createElementNS(NS, tag)
    for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v))
    for (const c of kids) c != null && e.append(c)
    return e
  }
  if (!sg.nodes.length) return note('No signal to draw.')
  const COL = [
    { x: 16, w: 290, title: 'STATE' },
    { x: 386, w: 250, title: 'DERIVED' },
    { x: 716, w: 268, title: 'READ BY' },
  ]
  const ROW = 34
  const BOX = 26
  const TOP = 34
  /** @type {Map<string, string[]>} */ const into = new Map()
  /** @type {Map<string, string[]>} */ const out = new Map()
  for (const [a, b] of sg.edges) out.set(a, [...(out.get(a) ?? []), b]), into.set(b, [...(into.get(b) ?? []), a])
  // (each column in turn: the first by name, the next by the mean row of their sources)
  /** @type {Map<string, number>} */ const row = new Map()
  const cols = [0, 1, 2].map((c) => sg.nodes.filter((n) => n.column === c))
  cols[0].sort((a, b) => a.label.localeCompare(b.label)).forEach((n, i) => row.set(n.id, i))
  for (const c of [1, 2]) {
    const mean = (/** @type {any} */ n) => {
      const r = (into.get(n.id) ?? []).map((s) => row.get(s)).filter((x) => x != null)
      return r.length ? r.reduce((a, b) => a + b, 0) / r.length : 1e9
    }
    cols[c].sort((a, b) => mean(a) - mean(b) || a.label.localeCompare(b.label)).forEach((n, i) => row.set(n.id, i))
  }
  const rows = Math.max(...cols.map((c) => c.length), 1)
  const H = TOP + rows * ROW + 8
  const W = 1000
  const y = (/** @type {string} */ id) => TOP + (row.get(id) ?? 0) * ROW
  const colOf = new Map(sg.nodes.map((n) => [n.id, n.column]))
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, 'data-graph': '', class: 'sg', role: 'img', 'aria-label': 'Signal graph' })
  for (const [i, c] of COL.entries()) svg.append(el('text', { x: c.x, y: 18, class: 'head' }, `${c.title} · ${cols[i].length}`))
  // edges under the nodes
  const edges = el('g')
  for (const [a, b] of sg.edges) {
    if (!row.has(a) || !row.has(b)) continue
    const x1 = COL[colOf.get(a) ?? 0].x + COL[colOf.get(a) ?? 0].w
    const x2 = COL[colOf.get(b) ?? 0].x
    const y1 = y(a) + BOX / 2
    const y2 = y(b) + BOX / 2
    const dx = Math.max(30, (x2 - x1) / 2)
    edges.append(el('path', { class: 'edge', 'data-a': a, 'data-b': b, d: `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}` }))
  }
  svg.append(edges)
  const fit = (/** @type {string} */ t, /** @type {number} */ px) => {
    const n = Math.floor(px / 6.7)
    return t.length > n ? t.slice(0, n - 1) + '…' : t
  }
  for (const n of sg.nodes) {
    const c = COL[n.column]
    const color = kindColor(n.kind)
    const label = n.column === 2 ? `${n.name || n.kind}` : n.label
    const badge = n.cold ? 'cold' : n.subscribers != null ? String(n.subscribers) : n.sub ?? ''
    const g = el(
      'g',
      { class: 'node' + (n.cold ? ' cold' : ''), 'data-node': n.id, transform: `translate(${c.x},${y(n.id)})`, style: `--k:${color}` },
      el('title', {}, `${n.label}\n${n.kind}${n.subscribers != null ? ` · ${n.subscribers} subscribers` : ''}${n.cold ? ' · cold: nothing reads it' : ''}`),
      el('rect', { width: c.w, height: BOX, rx: 5 }),
      el('rect', { class: 'bar', width: 3, height: BOX, rx: 1.5 }),
      ...(() => {
        // (a reader: its kind coloured, then what it is — an effect has nothing more to say)
        if (n.column !== 2 || n.kind === 'derived') return [el('text', { x: 11, y: 17 }, fit(label, c.w - 22 - badge.length * 6.7))]
        const rest = label.replace(/^(dom|effect) ?/, '')
        return [el('text', { x: 11, y: 17 }, el('tspan', { class: 'kind' }, n.kind), rest ? ' ' + fit(rest, c.w - 30 - (n.kind.length + 1) * 6.7 - badge.length * 6.7) : null)]
      })(),
      el('text', { x: c.w - 8, y: 17, class: 'badge', 'text-anchor': 'end' }, fit(badge, 60)),
    )
    svg.append(g)
  }
  // (hover: what the node reaches and what reaches it)
  const light = (/** @type {string | undefined} */ id) => {
    svg.classList.toggle('hot', !!id)
    if (!id) return
    /** @type {Set<string>} */ const on = new Set([id])
    for (const m of [out, into]) {
      /** @type {string[]} */ const stack = [id]
      while (stack.length) for (const x of m.get(/** @type {string} */ (stack.pop())) ?? []) if (!on.has(x)) on.add(x), stack.push(x)
    }
    for (const g of svg.querySelectorAll('.node')) g.classList.toggle('on', on.has(/** @type {string} */ (g.getAttribute('data-node'))))
    for (const p of svg.querySelectorAll('.edge')) p.classList.toggle('on', on.has(/** @type {string} */ (p.getAttribute('data-a'))) && on.has(/** @type {string} */ (p.getAttribute('data-b'))))
  }
  for (const g of svg.querySelectorAll('.node')) {
    const id = /** @type {string} */ (g.getAttribute('data-node'))
    g.addEventListener('mouseenter', () => light((keep.hover = id)))
    g.addEventListener('mouseleave', () => light((keep.hover = undefined)))
  }
  if (keep.hover && row.has(keep.hover)) light(keep.hover)
  const legend = h('div', { class: 'legend' }, KINDS.map(([k, c]) => h('span', null, h('i', { style: `background:${c}` }), k)), h('span', { class: 'muted' }, 'number: subscribers · hover a box to trace it'))
  return h('div', { class: 'graph' }, legend, svg)
}
