// Versions as semver orders them, prereleases included: 0.9.0-rc.1 < 0.9.0-rc.2 < 0.9.0 < 0.10.0
// (identifiers compared one by one, numbers as numbers and before words). Enough for the ledger: no
// ranges beyond a leading ^ or ~, which `versionOf` strips.

/** @param {string} v */
const parts = (v) => {
  const [core, pre = ''] = v.replace(/^[v^~=\s]+/, '').split('+')[0].split(/-(.*)/s)
  return { core: core.split('.').map((n) => Number(n) || 0), pre: pre ? pre.split('.') : [] }
}

/** -1, 0 or 1, as `a` is before, the same as, or after `b` @param {string} a @param {string} b */
export function compare(a, b) {
  const x = parts(a)
  const y = parts(b)
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] < y.core[i] ? -1 : 1
  // (a release is after its prereleases)
  if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : x.pre.length ? -1 : 1
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const [p, q] = [x.pre[i], y.pre[i]]
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1
    if (p === q) continue
    const [m, n] = [/^\d+$/.test(p), /^\d+$/.test(q)]
    if (m && n) return Number(p) < Number(q) ? -1 : 1
    if (m !== n) return m ? -1 : 1
    return p < q ? -1 : 1
  }
  return 0
}

/** a dependency's range as the version it names (`^0.9.0-rc.1` → `0.9.0-rc.1`), or null @param {unknown} range */
export const versionOf = (range) => {
  const m = typeof range === 'string' ? /\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/.exec(range) : null
  return m ? m[0] : null
}
