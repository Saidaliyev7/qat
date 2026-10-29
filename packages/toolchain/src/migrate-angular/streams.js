// What an RxJS stream in an Angular app is, so it converts to what it means (Phase 10 B2):
//
//   request — one value, then complete: an HttpClient call, a service method returning one, `of`,
//             `EMPTY`, `forkJoin`/`combineLatest` of requests → a promise (`.pipe(map)` → `.then`);
//   state   — a current value that changes: a `BehaviorSubject`, what is derived from one with
//             `map`/`distinctUntilChanged`, ActivatedRoute's `params` → a signal or a computed, read
//             as a value; `subscribe` to it is an `effect` in setup (it re-runs as Angular's did) and
//             its current value in an event handler or with `take(1)`;
//   other   — a stream over time (`timer`, `interval`, `debounceTime`, a `Subject` of events,
//             `valueChanges`) → not converted, named.
//
// The services are analyzed first (which fields are state, which methods return a request), to a
// fixpoint, so a component's `this.userService.isAuthenticated.pipe(…)` is known for what it is.

/** operators that keep a state stream a state (applied to its current value) */
const STATE_OPS = new Set(['map', 'distinctUntilChanged', 'tap', 'shareReplay', 'share', 'takeUntilDestroyed', 'takeUntil'])
/** operators that keep a request a request (the promise steps) */
export const REQUEST_OPS = new Set(['map', 'tap', 'catchError', 'switchMap', 'mergeMap', 'concatMap', 'exhaustMap', 'finalize', 'take', 'first', 'takeUntil', 'takeUntilDestroyed', 'shareReplay', 'share'])

const camel = (/** @type {string} */ s) => s[0].toLowerCase() + s.slice(1)
const prop = (/** @type {any} */ obj, /** @type {string} */ key) => obj?.properties?.find((/** @type {any} */ p) => p.type === 'Property' && (p.key.name ?? p.key.value) === key)?.value ?? null
const opName = (/** @type {any} */ op) => (op?.type === 'CallExpression' && op.callee.type === 'Identifier' ? op.callee.name : null)
const isCall = (/** @type {any} */ n, /** @type {string} */ name) => n?.type === 'CallExpression' && n.callee.type === 'MemberExpression' && n.callee.property?.name === name

/**
 * @typedef {{ states: Map<string, 'subject' | 'derived'>, requests: Set<string>, injected: Map<string, string>, requestFields: Set<string> }} ServiceStreams
 * @typedef {{ self?: ServiceStreams | null, services: Map<string, ServiceStreams>, singletons: Map<string, string>, props?: Map<string, string>, locals?: Map<string, string>, requestCalls?: Set<string> }} Env
 * `self`: the service being converted (its `this.x`); `singletons`: a singleton's name → its class;
 * `props`: a component's or service's property → the class it injected.
 */

/** the class an object expression is: `this.userService`, `userService`, `inject(UserService)`, `http` */
function classOf(/** @type {any} */ n, /** @type {Env} */ env) {
  if (n?.type === 'MemberExpression' && n.object.type === 'ThisExpression') {
    const k = n.property.name
    return env.self?.injected.get(k) ?? env.props?.get(k) ?? null
  }
  if (n?.type === 'Identifier') return env.singletons.get(n.name) ?? (n.name === 'http' ? 'HttpClient' : n.name === '__route' ? 'ActivatedRoute' : env.props?.get(n.name) ?? null)
  if (n?.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'inject') return n.arguments[0]?.name ?? null
  return null
}

/**
 * What a stream expression is.
 * @param {any} n @param {Env} env
 * @returns {'request' | 'state' | 'route' | 'mixed' | 'other' | null} null: not a stream the converter knows
 */
export function kindOf(n, env) {
  if (!n) return null
  if (n.type === 'TSNonNullExpression' || n.type === 'ParenthesizedExpression') return kindOf(n.expression, env)
  if (n.type === 'Identifier' && n.name === 'EMPTY') return 'request'
  if (n.type === 'Identifier') return /** @type {any} */ (env.locals?.get(n.name) ?? null)
  if (n.type === 'ConditionalExpression') {
    const a = kindOf(n.consequent, env)
    return a && a === kindOf(n.alternate, env) ? a : null
  }
  if (n.type === 'CallExpression') {
    const c = n.callee
    if (c.type === 'Identifier') {
      if (c.name === 'of' || c.name === 'throwError') return 'request'
      if ((c.name === 'combineLatest' || c.name === 'forkJoin') && n.arguments[0]?.type === 'ArrayExpression') {
        const ks = n.arguments[0].elements.map((/** @type {any} */ e) => kindOf(e, env))
        if (ks.every((/** @type {any} */ k) => k === 'request')) return 'request'
        if (c.name === 'combineLatest' && ks.every((/** @type {any} */ k) => k === 'state' || k === 'route')) return 'state'
        if (ks.every((/** @type {any} */ k) => k === 'request' || k === 'state' || k === 'route')) return 'mixed'
        return 'other'
      }
      if (/^(timer|interval|fromEvent|merge|race|zip|defer|from)$/.test(c.name)) return 'other'
      if (env.requestCalls?.has(c.name)) return 'request'
      return null
    }
    if (c.type !== 'MemberExpression') return null
    const m = c.property?.name
    if (m === 'pipe') {
      const base = kindOf(c.object, env)
      if (!base) return null
      const ops = n.arguments.map(opName)
      if (base === 'request') return ops.every((/** @type {any} */ o) => o && REQUEST_OPS.has(o)) ? 'request' : 'other'
      if (base === 'state' || base === 'route') return ops.every((/** @type {any} */ o) => o && STATE_OPS.has(o)) ? base : ops.every((/** @type {any} */ o) => o && REQUEST_OPS.has(o)) ? base : 'other'
      return base
    }
    if (m === 'asObservable') return kindOf(c.object, env)
    const cls = classOf(c.object, env)
    if (cls === 'HttpClient' && /^(get|post|put|patch|delete|request|head|options)$/.test(m)) return 'request'
    if (c.object.type === 'ThisExpression' && env.self?.requests.has(m)) return 'request'
    if (cls && env.services.get(cls)?.requests.has(m)) return 'request'
    return null
  }
  if (n.type === 'MemberExpression' && !n.computed) {
    const f = n.property.name
    if (n.object.type === 'ThisExpression' && env.self?.states.has(f)) return 'state'
    if (n.object.type === 'ThisExpression' && env.self?.requestFields?.has(f)) return 'request'
    const cls = classOf(n.object, env)
    if (cls === 'ActivatedRoute') return /^(params|paramMap|queryParams|queryParamMap|data)$/.test(f) ? 'route' : f === 'url' || f === 'fragment' ? 'other' : null
    if (cls && env.services.get(cls)?.states.has(f)) return 'state'
    if (/^(valueChanges|statusChanges|events)$/.test(f)) return 'other'
  }
  return null
}

/**
 * A state stream's current value as an expression (`src` gives a node's text, already rewritten for
 * where it goes): `this.userService.isAuthenticated` → `this.userService.isAuthenticated()`;
 * `s.pipe(map(f), distinctUntilChanged())` → `(f)(s())`; `combineLatest([a, b])` → `[a(), b()]`;
 * route params → `params()`.
 * @param {any} n @param {Env} env @param {(n: any) => string} src
 * @returns {string | null} null: not a value it can write
 */
export function valueOf(n, env, src) {
  if (n.type === 'TSNonNullExpression' || n.type === 'ParenthesizedExpression') return valueOf(n.expression, env, src)
  if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression') {
    const m = n.callee.property?.name
    if (m === 'asObservable') return valueOf(n.callee.object, env, src)
    if (m === 'pipe') {
      let v = valueOf(n.callee.object, env, src)
      for (const op of n.arguments) {
        const o = opName(op)
        if (v === null || !o || !STATE_OPS.has(o)) return null
        if (o === 'map') v = `(${src(op.arguments[0])})(${v})`
        else if (o === 'tap') v = `((v) => ((${src(op.arguments[0])})(v), v))(${v})`
      }
      return v
    }
  }
  if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'combineLatest') {
    const vs = n.arguments[0].elements.map((/** @type {any} */ e) => valueOf(e, env, src))
    return vs.some((/** @type {any} */ v) => v === null) ? null : `[${vs.join(', ')}]`
  }
  if (n.type === 'MemberExpression') {
    // (the route's: read after routeChanged(), which the effect tracks, so it re-runs on a navigation)
    if (classOf(n.object, env) === 'ActivatedRoute')
      return {
        params: '(routeChanged(), params())',
        paramMap: '(routeChanged(), { get: (k) => params()[k] ?? null, has: (k) => params()[k] != null })',
        queryParams: '(routeChanged(), Object.fromEntries(new URLSearchParams(location.search)))',
        queryParamMap: '(routeChanged(), new URLSearchParams(location.search))',
        data: '__routeData',
      }[/** @type {string} */ (n.property.name)] ?? null
    if (n.object.type === 'CallExpression' && n.object.callee.name === 'inject') return `${camel(n.object.arguments[0].name)}.${n.property.name}()`
    return `${src(n)}()`
  }
  return null
}

/**
 * The services' streams: which fields are state (a BehaviorSubject, or derived from state), which
 * methods return a request; to a fixpoint (a method returning another's request is one too).
 * @param {any} project
 * @returns {Map<string, ServiceStreams>}
 */
export function serviceStreams(project) {
  /** @type {Map<string, ServiceStreams>} */ const out = new Map()
  const services = [...project.classes.values()].filter((c) => c.kind === 'service')
  for (const s of services) {
    /** @type {ServiceStreams} */ const info = { states: new Map(), requests: new Set(), injected: new Map(), requestFields: new Set() }
    for (const m of s.node.body.body) {
      if (m.type === 'PropertyDefinition' && m.value?.type === 'CallExpression' && m.value.callee.name === 'inject' && m.value.arguments[0]?.name) info.injected.set(m.key.name, m.value.arguments[0].name)
      if (m.type === 'PropertyDefinition' && m.value?.type === 'NewExpression' && m.value.callee.name === 'BehaviorSubject') info.states.set(m.key.name, 'subject')
      if (m.type === 'PropertyDefinition' && m.value?.type === 'NewExpression' && m.value.callee.name === 'BehaviorSubject') continue
      if (m.type === 'MethodDefinition' && m.kind === 'constructor')
        for (const p of m.value.params) {
          const param = p.type === 'TSParameterProperty' ? p.parameter : p
          const t = param.typeAnnotation?.typeAnnotation?.typeName?.name
          if (t && param.name) info.injected.set(param.name, t)
        }
    }
    out.set(s.name, info)
  }
  /** @type {Map<string, string>} */ const singletons = new Map(services.map((s) => [camel(s.name), s.name]))
  for (let round = 0, changed = true; changed && round < 8; round++) {
    changed = false
    for (const s of services) {
      const info = /** @type {ServiceStreams} */ (out.get(s.name))
      const env = { self: info, services: out, singletons }
      // (a field a request is cached in: `this.info$ = this.http.get(…).pipe(shareReplay())`)
      walkAll(s.node.body, (n) => {
        if (n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression' && n.left.object.type === 'ThisExpression' && !info.requestFields.has(n.left.property.name) && kindOf(n.right, env) === 'request') info.requestFields.add(n.left.property.name), (changed = true)
      })
      for (const m of s.node.body.body) {
        if (m.type === 'PropertyDefinition' && m.value && !info.states.has(m.key.name) && kindOf(m.value, env) === 'state') info.states.set(m.key.name, 'derived'), (changed = true)
        if (m.type === 'MethodDefinition' && m.kind === 'method' && !info.requests.has(m.key.name) && returnsRequest(m.value.body, env)) info.requests.add(m.key.name), (changed = true)
      }
    }
  }
  return out
}

function walkAll(/** @type {any} */ n, /** @type {(n: any) => void} */ f) {
  if (!n || typeof n !== 'object') return
  if (Array.isArray(n)) return n.forEach((x) => walkAll(x, f))
  if (typeof n.type === 'string') f(n)
  for (const k in n) if (k !== 'parent' && n[k] && typeof n[k] === 'object') walkAll(n[k], f)
}

/** a method body returning a request (each `return` that returns a stream returns one) */
function returnsRequest(/** @type {any} */ body, /** @type {Env} */ env) {
  /** @type {any[]} */ const rets = []
  const walk = (/** @type {any} */ n) => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(walk)
    if (/Function/.test(n.type ?? '') && n !== body) return
    if (n.type === 'ReturnStatement' && n.argument) rets.push(n.argument)
    for (const k in n) if (k !== 'parent' && n[k] && typeof n[k] === 'object') walk(n[k])
  }
  walk(body)
  const ks = rets.map((r) => kindOf(r, env))
  return ks.some((k) => k === 'request') && ks.every((k) => k === 'request' || k === null)
}

export { prop, isCall, opName }
