// What one runtime unit costs (gzip bytes), for the report diff's "this change brings `portal` into
// 12 routes, +80 B each". A unit of the `qat` entry costs the core's size with it minus without it;
// a secondary entry (`qat/portal`) its own minified gzip size, with the core left out.
import { gzipSync } from 'node:zlib'
import { decide, fullDefine } from '../units.js'

/**
 * @param {import('../units.js').Catalogue} cat
 * @param {{ findings: () => any[], coreSize: (cat: any, trim: any, names: string[] | null) => Promise<number>, trim: any, names: string[] | null, memo: { get: (k: string) => any, set: (k: string, v: any) => any } }} o
 */
export function unitCoster(cat, o) {
  return async (/** @type {string} */ unit) => {
    const d = cat.units[unit]
    if (!d || unit === 'core') return null
    if (d.entry) {
      const k = `entry:${cat.version}:${d.entry}`
      const hit = o.memo.get(k)
      if (hit !== undefined) return hit
      const { rolldown } = await import('rolldown')
      const file = cat.exports[d.entry]
      if (!file) return null
      const b = await rolldown({
        input: '\0unit',
        plugins: [{ name: 'unit', resolveId: (id) => (id === '\0unit' ? id : id === d.entry ? file : id === 'qat' || id.startsWith('qat/') ? { id, external: true } : null), load: (id) => (id === '\0unit' ? `export * from ${JSON.stringify(d.entry)}` : null) }],
        external: (id) => !id.startsWith('\0') && id !== d.entry && !id.startsWith('.') && !id.startsWith('/'),
        transform: { define: { ...fullDefine(cat), 'import.meta.env.DEV': 'false' } },
        logLevel: 'silent',
      })
      const out = await b.generate({ format: 'esm', minify: true })
      await b.close()
      return o.memo.set(k, gzipSync(out.output.map((c) => (c.type === 'chunk' ? c.code : '')).join('')).length)
    }
    const all = o.findings()
    const without = decide(
      cat,
      all.filter((f) => f.unit !== unit && !(cat.units[f.unit]?.needs ?? []).includes(unit)),
    )
    if (without.kept.has(unit)) return 0
    return (await o.coreSize(cat, o.trim, o.names)) - (await o.coreSize(cat, without, o.names))
  }
}
