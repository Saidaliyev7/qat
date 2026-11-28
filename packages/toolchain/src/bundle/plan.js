// Exact per-route chunk sets (additions §6.2.1, Phase 7b): which chunk each module goes to.
//
// The input is the module graph (static and dynamic imports) with each module's minified size;
// the output names a chunk for every module, and the rule that put it there. Nothing is guessed
// from file names: the route set of a module is the set of split points whose static closure
// holds it.
//
//   entry      an entry point (index.html's module script, a federation expose): its own chunk
//   split      a dynamic import target — page(), layout(), lazy(), remote(): its own chunk
//   own        3 kB or more (minified): its own chunk, addressed by its own content
//   merged     under 3 kB: merged into its most common requester among the modules of the same
//              route set (a requester with another set would make some route load code it does
//              not need)
//   route-set  under 3 kB with no requester of its set: one chunk per route set
//   package    a package's modules (qat and @qatjs/* count as one package) per route set: one unit,
//              placed by the rules above as a whole
//
// A module statically reached from an entry is loaded with it, so a split point that only that
// entry can reach does not count in that module's set (it is loaded first, whatever the route).
// A page is never loaded without its layouts (`under`, from the route table): a module a layout
// holds is loaded with every page under it, so those pages do not count in its set either — what
// a layout and its pages share is one chunk of the layout's set, not one for every group of pages
// that happens to use it. And a layout every route is under (`always`) is loaded whatever the
// route, as the entry is: what it holds is of the entry's set (D360).
// Modules of one static import cycle stay together, and no chunk imports a chunk that imports it
// (its execution order would depend on which chunk loads first): no merge makes such a ring, and
// the units a package's modules close into one are one chunk.
//
// The same function runs in `qatjs compress` (over Rolldown's graph) and in `qatjs dev` (over the
// compiler's, for the production view of the current route).

/** "modules smaller than 3 kB (minified)" */
export const SMALL = 3000

/** the planner's version: part of its cache key, so a plan made by an older planner is not reused */
export const PLAN_VERSION = 4

/**
 * @typedef {{ id: string, size: number, imports: string[], dynamicImports: string[], entry?: boolean, pkg?: string | null, package?: string | null }} PlanModule
 * @typedef {'entry' | 'split' | 'own' | 'merged' | 'route-set' | 'package'} Rule
 * @typedef {{ rule: Rule, into?: string, unit: number }} Placement
 * @typedef {{ index: number, name: string | null, root: string | null, head: string, modules: string[], set: string[], size: number, rule: Rule }} Unit
 * @typedef {{ units: Unit[], placement: Map<string, Placement>, sets: Map<string, string[]>, nameOf: (id: string) => string | null, margin: number }} Plan
 *   `margin`: the plan stays the same while the modules' sizes change by at most this many bytes in
 *   all (graph.js reuses it then: a one-file edit rarely moves a unit across 3 kB)
 */

/**
 * @param {PlanModule[]} list
 * @param {{ small?: number, label?: (id: string) => string, under?: Map<string, string[]>, always?: string[] }} [options]
 *   `label`: a module's short name (chunk names are made from it), by default its file name without
 *   the extension; `under`: a split point → the split points it is never loaded without (a page's
 *   layouts, a layout's outer layouts); `always`: the split points every route loads (a layout
 *   around the whole table)
 * @returns {Plan}
 */
export function plan(list, { small = SMALL, label = defaultLabel, under, always } = {}) {
  // (every decision a size takes part in, and how far that size is from changing it)
  let margin = Infinity
  const atLeast = (/** @type {number} */ size) => {
    const big = size >= small
    margin = Math.min(margin, big ? size - small : small - 1 - size)
    return big
  }
  const mods = [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const byId = new Map(mods.map((m) => [m.id, m]))
  const known = (/** @type {string} */ id) => byId.has(id)
  /** @type {Map<string, string[]>} */ const out = new Map(mods.map((m) => [m.id, [...new Set(m.imports.filter(known))].sort()]))
  /** @type {Map<string, string[]>} */ const dyn = new Map(mods.map((m) => [m.id, [...new Set(m.dynamicImports.filter(known))].sort()]))
  const entries = mods.filter((m) => m.entry).map((m) => m.id)
  const splits = [...new Set(mods.flatMap((m) => dyn.get(m.id) ?? []))].filter((id) => !byId.get(id)?.entry).sort()
  const roots = [...entries, ...splits]
  const isRoot = new Set(roots)

  // the route set of each module: the roots whose static closure holds it (as root indices,
  // ascending: roots are walked in order)
  /** @type {Map<string, number[]>} */ const reach = new Map(mods.map((m) => [m.id, []]))
  // (each module's static closure once — a thousand pages share the header's — then each root's)
  /** @type {Map<string, string[]>} */ const closureOf = new Map()
  const closure = (/** @type {string} */ start) => {
    const hit = closureOf.get(start)
    if (hit) return hit
    const seen = new Set()
    const stack = [start]
    while (stack.length) {
      const id = /** @type {string} */ (stack.pop())
      if (seen.has(id)) continue
      seen.add(id)
      const done = id !== start && closureOf.get(id)
      if (done) for (const x of done) seen.add(x)
      else for (const n of out.get(id) ?? []) stack.push(n)
    }
    const list = [...seen]
    closureOf.set(start, list)
    return list
  }
  // (deepest first, so a module's closure is ready when its importers need it)
  for (const id of cycles(mods.map((m) => m.id), out).flat()) closure(id)
  roots.forEach((r, ri) => {
    for (const id of closure(r)) /** @type {number[]} */ (reach.get(id)).push(ri)
  })
  // which entries can reach each split point (by any import): one that only entry E reaches loads after E
  /** @type {Map<string, Set<number>>} */ const entriesOf = new Map(splits.map((s) => [s, new Set()]))
  entries.forEach((e, ei) => {
    const seen = new Set()
    const stack = [e]
    while (stack.length) {
      const id = /** @type {string} */ (stack.pop())
      if (seen.has(id)) continue
      seen.add(id)
      entriesOf.get(id)?.add(ei)
      for (const n of out.get(id) ?? []) stack.push(n)
      for (const n of dyn.get(id) ?? []) stack.push(n)
    }
  })
  /** split point index → the one entry that alone reaches it (else -1) */
  const onlyEntry = roots.map((r) => {
    const e = entriesOf.get(r)
    return e?.size === 1 ? [...e][0] : -1
  })
  // each split point's importers (by dynamic import): a module every one of them holds statically is
  // loaded before the split point can be, so the split point does not count in its set (10b B1,
  // D284 — a lazily loaded component's runtime unit stays where its page already has it)
  /** @type {Map<string, string[]>} */ const importersOf = new Map(splits.map((sp) => [sp, []]))
  for (const m of mods) for (const d of dyn.get(m.id) ?? []) importersOf.get(d)?.push(m.id)
  /** @type {Map<string, Set<string>>} */ const closureSet = new Map()
  const holds = (/** @type {string} */ importer, /** @type {string} */ id) => {
    let c = closureSet.get(importer)
    if (!c) closureSet.set(importer, (c = new Set(closure(importer))))
    return c.has(id)
  }
  const preloaded = (/** @type {number} */ r, /** @type {string} */ id) => {
    if (r < entries.length) return false
    const imp = importersOf.get(roots[r]) ?? []
    return imp.length > 0 && imp.every((x) => x !== roots[r] && holds(x, id))
  }
  // a split point's layouts, as root indices — when whatever imports it imports them as well (the
  // route table does; a page that a `lazy()` elsewhere names too can load without its layout)
  const rootIndex = new Map(roots.map((r, i) => [r, i]))
  const above = roots.map((r) => {
    const imp = importersOf.get(r) ?? []
    const over = (under?.get(r) ?? []).filter((l) => l !== r && rootIndex.has(l))
    return imp.length && over.every((l) => imp.every((x) => dyn.get(x)?.includes(l))) ? over.map((l) => /** @type {number} */ (rootIndex.get(l))) : []
  })
  const everywhere = new Set((always ?? []).map((r) => rootIndex.get(r) ?? -1).filter((r) => r >= entries.length && onlyEntry[r] >= 0 && above[r].length === (under?.get(roots[r]) ?? []).length && (importersOf.get(roots[r]) ?? []).length))
  /** @type {Map<string, string>} */ const setKey = new Map()
  /** @type {Map<string, number[]>} */ const setOf = new Map()
  for (const m of mods) {
    let s = /** @type {number[]} */ (reach.get(m.id))
    // (a split point every route loads, reached from one entry alone, counts as that entry)
    if (everywhere.size && s.some((r) => everywhere.has(r))) s = [...new Set(s.map((r) => (everywhere.has(r) ? onlyEntry[r] : r)))].sort((a, b) => a - b)
    // (entries come first among the roots: indices below entries.length)
    if (s.length && s[0] < entries.length) {
      const own = new Set(s.filter((r) => r < entries.length))
      s = s.filter((r) => r < entries.length || !own.has(onlyEntry[r]))
    }
    if (s.length > 1) {
      const kept = s.filter((r) => !preloaded(r, m.id))
      if (kept.length) s = kept
    }
    if (under && s.length > 1) {
      const all = s
      const kept = s.filter((r) => !above[r].some((l) => all.includes(l)))
      if (kept.length) s = kept
    }
    const key = s.join(',')
    setKey.set(m.id, key)
    if (!setOf.has(key)) setOf.set(key, s)
  }
  /** @type {Map<string, string[]>} route set key → its roots (made when asked) */
  const sets = new Map()
  const setNamed = (/** @type {string} */ key) => {
    let v = sets.get(key)
    if (!v) sets.set(key, (v = (setOf.get(key) ?? []).map((i) => roots[i])))
    return v
  }

  // ------------------------------------------------------------ units (union-find over modules)
  /** @type {Map<string, string>} */ const parent = new Map(mods.map((m) => [m.id, m.id]))
  const find = (/** @type {string} */ id) => {
    let r = id
    while (parent.get(r) !== r) r = /** @type {string} */ (parent.get(r))
    for (let x = id; x !== r; ) {
      const n = /** @type {string} */ (parent.get(x))
      parent.set(x, r)
      x = n
    }
    return r
  }
  /** unit representative → its data */
  /** @type {Map<string, { modules: string[], size: number, root: string | null, head: string, rule: Rule, pkg: string | null }>} */
  const units = new Map()
  /** @type {Map<string, Placement & { unit: any }>} */ const placement = new Map()
  for (const m of mods) {
    units.set(m.id, { modules: [m.id], size: m.size, root: isRoot.has(m.id) ? m.id : null, head: m.id, rule: m.entry ? 'entry' : isRoot.has(m.id) ? 'split' : m.pkg ? 'package' : 'own', pkg: m.pkg ?? null })
    placement.set(m.id, { rule: m.entry ? 'entry' : isRoot.has(m.id) ? 'split' : m.pkg ? 'package' : 'own', unit: 0 })
  }
  /** join unit b into unit a (a's representative wins) */
  const join = (/** @type {string} */ a, /** @type {string} */ b) => {
    const ra = find(a)
    const rb = find(b)
    if (ra === rb) return ra
    const ua = /** @type {any} */ (units.get(ra))
    const ub = /** @type {any} */ (units.get(rb))
    ua.modules.push(...ub.modules)
    ua.size += ub.size
    ua.root ??= ub.root
    units.delete(rb)
    parent.set(rb, ra)
    return ra
  }

  // a package's modules of one route set are one unit
  /** @type {Map<string, string>} */ const pkgUnit = new Map()
  for (const m of mods) {
    if (!m.pkg || isRoot.has(m.id)) continue
    const k = m.pkg + '\0' + setKey.get(m.id)
    const first = pkgUnit.get(k)
    if (first) join(first, m.id)
    else pkgUnit.set(k, m.id)
  }

  // static import cycles stay in one unit
  for (const scc of cycles(mods.map((m) => m.id), out)) {
    if (scc.length < 2) continue
    const root = scc.find((id) => isRoot.has(id))
    for (const id of scc) join(root ?? scc[0], id)
  }

  /** the units a unit imports statically */
  const succ = (/** @type {string} */ u) => {
    const s = new Set()
    for (const id of /** @type {any} */ (units.get(u)).modules) for (const n of out.get(id) ?? []) if (find(n) !== u) s.add(find(n))
    return s
  }
  // and neither do units that import each other. A package's modules of one route set were joined
  // above whatever stands between them: `pa` → `pb` → `pa/base.js` made two chunks, each importing
  // the other — and a chunk is evaluated whole, so `pb` ran before `pa/base.js` had (D351: the
  // built page threw where the modules, one by one, run). The units of such a ring are one chunk.
  {
    const ids = [...units.keys()].sort()
    const edges = new Map(ids.map((u) => [u, [...succ(u)].sort()]))
    for (const ring of cycles(ids, edges)) {
      if (ring.length < 2) continue
      const root = ring.find((u) => /** @type {any} */ (units.get(u)).root)
      for (const u of ring) join(root ?? ring[0], u)
    }
  }
  /** is there a path a ⇝ b in the unit graph? */
  const reaches = (/** @type {string} */ a, /** @type {string} */ b) => {
    const seen = new Set()
    const stack = [a]
    while (stack.length) {
      const u = /** @type {string} */ (stack.pop())
      if (u === b) return true
      if (seen.has(u)) continue
      seen.add(u)
      for (const n of succ(u)) stack.push(n)
    }
    return false
  }
  /** would joining units a and b make a cycle between chunks (a path from one to the other through a third)? */
  const cycleIf = (/** @type {string} */ a, /** @type {string} */ b) => [...succ(a)].some((s) => s !== b && reaches(s, b)) || [...succ(b)].some((s) => s !== a && reaches(s, a))
  /** @type {Map<string, string[]>} module → the modules that import it statically */
  const importers = new Map()
  for (const [from, tos] of out)
    for (const to of tos) {
      const list = importers.get(to)
      if (list) list.push(from)
      else importers.set(to, [from])
    }

  /** is a module of `unit` imported from outside it and outside unit `h`? */
  const lent = (/** @type {{ modules: string[] }} */ unit, /** @type {string} */ h) => unit.modules.some((id) => (importers.get(id) ?? []).some((x) => find(x) !== find(unit.modules[0]) && find(x) !== h))
  // under 3 kB: merged into the most common requester of the same route set, deepest units first
  const order = topoOrder([...units.keys()], succ).reverse()
  for (const u0 of order) {
    if (!units.has(u0)) continue
    const u = find(u0)
    const unit = /** @type {any} */ (units.get(u))
    if (unit.root || atLeast(unit.size)) continue
    const key = setKey.get(unit.modules[0])
    /** requester unit → import edges into u */
    /** @type {Map<string, number>} */ const count = new Map()
    for (const id of unit.modules)
      for (const imp of importers.get(id) ?? []) {
        const h = find(imp)
        // (never into an entry: Rolldown keeps an entry's own chunk to itself in some cases —
        // a top-level await — so a module merged there could land elsewhere than planned)
        if (h === u || setKey.get(imp) !== key || byId.get(/** @type {any} */ (units.get(h)).root ?? '')?.entry) continue
        // (nor into a split point's, when other chunks import the module — a layout's pages do:
        // Rolldown moves what chunks share out of a split point's own chunk)
        if (/** @type {any} */ (units.get(h)).root && lent(unit, h)) continue
        count.set(h, (count.get(h) ?? 0) + 1)
      }
    const candidates = [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    for (const [h] of candidates) {
      if (cycleIf(h, u)) continue
      const into = /** @type {any} */ (units.get(h)).head
      for (const id of unit.modules) placement.set(id, { rule: 'merged', into, unit: 0 })
      join(h, u)
      break
    }
  }
  // what is left under 3 kB, outside the roots: one chunk per route set
  /** @type {Map<string, string[]>} */ const bySet = new Map()
  for (const [u, unit] of [...units].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (unit.root || atLeast(unit.size)) continue
    const key = /** @type {string} */ (setKey.get(unit.modules[0]))
    const group = bySet.get(key)
    if (group) group.push(u)
    else bySet.set(key, [u])
  }
  for (const group of bySet.values()) {
    let first = group[0]
    for (const id of /** @type {any} */ (units.get(first)).modules) if (placement.get(id)?.rule !== 'merged') placement.set(id, { rule: 'route-set', unit: 0 })
    for (const u of group.slice(1)) {
      const unit = units.get(find(u))
      if (!unit) continue
      if (cycleIf(find(first), find(u))) continue
      for (const id of unit.modules) if (placement.get(id)?.rule !== 'merged') placement.set(id, { rule: 'route-set', unit: 0 })
      first = join(first, u)
    }
  }

  // ------------------------------------------------------------ names and the result
  // (the most shared units name first: the initial set's `qat` is plain `qat`)
  const setSize = (/** @type {{ head: string }} */ u) => setOf.get(/** @type {string} */ (setKey.get(u.head)))?.length ?? 0
  const list2 = [...units.values()].sort((a, b) => setSize(b) - setSize(a) || b.size - a.size || (a.head < b.head ? -1 : 1))
  /** @type {Unit[]} */ const result = []
  const taken = new Set()
  // (names depend on the order only when two units would take the same one)
  let collided = false
  for (const u of list2) {
    let name = null
    if (!u.root) {
      const pkgs = new Set(u.modules.map((id) => byId.get(id)?.package ?? byId.get(id)?.pkg))
      const base = u.modules.every((id) => byId.get(id)?.pkg) ? String(pkgs.size === 1 ? [...pkgs][0] : u.pkg).replace(/^@[^/]+\//, '') : label(u.head)
      name = sanitize(base)
      if (taken.has(name)) collided = true
      if (taken.has(name)) name = sanitize(label(u.head) === base ? base : base + '-' + label(u.head))
      for (let i = 2; taken.has(name); i++) name = sanitize(base) + '-' + i
      taken.add(name)
    }
    const index = result.length
    const modules = [...u.modules].sort()
    for (const id of modules) /** @type {any} */ (placement.get(id)).unit = index
    result.push({ index, name, root: u.root, head: u.head, modules, set: setNamed(/** @type {string} */ (setKey.get(u.head))), size: u.size, rule: u.root ? u.rule : atLeast(u.size) ? (u.modules.every((id) => placement.get(id)?.rule === 'package') ? 'package' : 'own') : 'route-set' })
  }
  // (with a name taken twice, the order decided who has which: how far apart the sizes that ordered
  // two named units of one route-set size are)
  if (collided) {
    const named = list2.filter((u) => !u.root)
    for (let i = 1; i < named.length; i++) if (setSize(named[i - 1]) === setSize(named[i])) margin = Math.min(margin, Math.abs(named[i - 1].size - named[i].size) - 1)
  }
  // (the rule of each module of an own chunk: 'own', or 'package' for a package's modules)
  for (const u of result) if (!u.root && u.size >= small) for (const id of u.modules) if (placement.get(id)?.rule !== 'merged') /** @type {any} */ (placement.get(id)).rule = byId.get(id)?.pkg ? 'package' : 'own'
  const nameOf = (/** @type {string} */ id) => {
    const p = placement.get(id)
    return p ? result[p.unit].name : null
  }
  return { units: result, placement, sets, nameOf, margin }
}

const defaultLabel = (/** @type {string} */ id) => (id.split(/[\\/]/).pop() ?? id).replace(/\.[^.]*$/, '').replace(/\.qx$/, '') || 'chunk'
const sanitize = (/** @type {string} */ s) => s.replace(/[^\w.-]+/g, '-').replace(/^[-.]+|-+$/g, '') || 'chunk'

/** strongly connected components (Tarjan, iterative) */
function cycles(/** @type {string[]} */ ids, /** @type {Map<string, string[]>} */ out) {
  let index = 0
  /** @type {Map<string, number>} */ const idx = new Map()
  /** @type {Map<string, number>} */ const low = new Map()
  const on = new Set()
  /** @type {string[]} */ const stack = []
  /** @type {string[][]} */ const comps = []
  for (const start of ids) {
    if (idx.has(start)) continue
    /** @type {[string, number][]} */ const work = [[start, 0]]
    while (work.length) {
      const frame = work[work.length - 1]
      const [v, i] = frame
      if (i === 0 && !idx.has(v)) idx.set(v, index), low.set(v, index), index++, stack.push(v), on.add(v)
      const next = out.get(v) ?? []
      if (i < next.length) {
        frame[1]++
        const w = next[i]
        if (!idx.has(w)) work.push([w, 0])
        else if (on.has(w)) low.set(v, Math.min(/** @type {number} */ (low.get(v)), /** @type {number} */ (idx.get(w))))
        continue
      }
      work.pop()
      if (work.length) {
        const p = work[work.length - 1][0]
        low.set(p, Math.min(/** @type {number} */ (low.get(p)), /** @type {number} */ (low.get(v))))
      }
      if (low.get(v) === idx.get(v)) {
        /** @type {string[]} */ const comp = []
        let w
        do {
          w = /** @type {string} */ (stack.pop())
          on.delete(w)
          comp.push(w)
        } while (w !== v)
        comps.push(comp.sort())
      }
    }
  }
  return comps
}

/** units in topological order (importers before what they import); cycles broken by id order */
function topoOrder(/** @type {string[]} */ ids, /** @type {(u: string) => Set<string>} */ succ) {
  const sorted = [...ids].sort()
  const seen = new Set()
  /** @type {string[]} */ const post = []
  for (const s of sorted) {
    if (seen.has(s)) continue
    /** @type {[string, string[]][]} */ const work = [[s, [...succ(s)].sort()]]
    seen.add(s)
    while (work.length) {
      const [v, next] = work[work.length - 1]
      const w = next.shift()
      if (w === undefined) {
        work.pop()
        post.push(v)
        continue
      }
      if (seen.has(w)) continue
      seen.add(w)
      work.push([w, [...succ(w)].sort()])
    }
  }
  return post.reverse()
}
