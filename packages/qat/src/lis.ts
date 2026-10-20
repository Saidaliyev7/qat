// SPDX-License-Identifier: MIT
// part of unit `list`: the longest increasing subsequence (minimal moves when rows reorder).

/** Longest increasing subsequence over `a` (ignoring -1); returns positions in `a`. */
export function lis(a: Int32Array): number[] {
  const p = new Int32Array(a.length)
  const r: number[] = []
  for (let i = 0; i < a.length; i++) {
    const v = a[i]
    if (v < 0) continue
    let lo = 0
    let hi = r.length
    while (lo < hi) {
      const m = (lo + hi) >> 1
      a[r[m]] < v ? (lo = m + 1) : (hi = m)
    }
    p[i] = lo ? r[lo - 1] : -1
    r[lo] = i
  }
  for (let k = r.length, i = r[k - 1]; k--; i = p[i]) r[k] = i
  return r
}
