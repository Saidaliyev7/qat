// `qatjs dev --count` (10b B4, D289): this session's counters for the app's local profile — route
// visits and transitions (by pattern, from the router), how many of each component's elements were
// rendered and how many were ever seen (an IntersectionObserver). Counters only; posted to this dev
// server, which adds them to qat.profile.json in the app. Nothing goes anywhere else.
const G = /** @type {any} */ (globalThis)
const delta = { visits: /** @type {Record<string, number>} */ ({}), transitions: /** @type {Record<string, number>} */ ({}), components: /** @type {Record<string, { rendered: number, visible: number }>} */ ({}) }
const inc = (/** @type {Record<string, number>} */ o, /** @type {string} */ k) => (o[k] = (o[k] ?? 0) + 1)
let last = /** @type {string | null} */ (null)
const visit = (/** @type {string} */ path) => {
  if (path === last) return
  inc(delta.visits, path)
  if (last !== null) inc(delta.transitions, `${last} -> ${path}`)
  last = path
}
/** which component each observed element is of (its graph id, `src/a.qx#Comp`) */
const of = new WeakMap()
const seen = new IntersectionObserver((entries) => {
  for (const e of entries)
    if (e.isIntersecting) {
      const c = of.get(e.target)
      if (c) delta.components[c].visible++
      seen.unobserve(e.target)
    }
})
G.__qat_count = {
  /** the app's router (hot.r): each route it shows, by pattern */
  router(/** @type {any} */ r) {
    const at = () => r.route?.()?.path
    let prev = at()
    if (prev) visit(prev)
    setInterval(() => {
      const now = at()
      if (now && now !== prev) visit((prev = now))
    }, 100)
  },
  /** a bound element (hot.d, `src/a.qx#Comp.<tag>`): one rendered, seen or not */
  dom(/** @type {string} */ id, /** @type {Element} */ el) {
    // (`src/a.qx#Comp.<tag>#2` → `src/a.qx#Comp`: the component, not the element)
    const c = id.replace(/^([^#]*#[^.]*)\..*$/, '$1')
    ;(delta.components[c] ??= { rendered: 0, visible: 0 }).rendered++
    of.set(el, c)
    if (el instanceof Element) seen.observe(el)
  },
}
const send = () => {
  const body = JSON.stringify(delta)
  if (!Object.keys(delta.visits).length && !Object.keys(delta.components).length) return
  delta.visits = {}
  delta.transitions = {}
  for (const c of Object.values(delta.components)) (c.rendered = 0), (c.visible = 0)
  fetch('/@qatjs/count', { method: 'POST', body, keepalive: true }).catch(() => {})
}
setInterval(send, 5000)
addEventListener('pagehide', send)
addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && send())
