// Import-map keys in a federated build (14 D, D324): a shared @qatjs package is imported by a key
// derived from its specifier alone, so a shell and its remotes, built apart, agree; the manifest
// lists each key with its name; qatjs dev serves the same keys.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { keyedImports, keyedSpec, manifest, shareKey } from '../src/federation.js'

const repo = join(import.meta.dirname, '../../..')
/** every entry of every @qatjs package here, as a specifier */
const specs = readdirSync(join(repo, 'packages')).flatMap((d) => {
  let p: any
  try {
    p = JSON.parse(readFileSync(join(repo, 'packages', d, 'package.json'), 'utf8'))
  } catch {
    return []
  }
  if (!String(p.name).startsWith('@qatjs/')) return []
  return Object.keys(p.exports ?? { '.': '' }).filter((k) => !k.includes('*') && !k.endsWith('.json') && !k.endsWith('.css')).map((k) => (k === '.' ? p.name : p.name + k.slice(1)))
})

describe('shareKey: the import-map key of a shared specifier', () => {
  it('the table: the core #q, its entries #q/<entry>, a package #<pkg>[/<entry>], anything else its name', () => {
    expect(['@qatjs/core', '@qatjs/core/deep', '@qatjs/core/version/live', '@qatjs/router', '@qatjs/load/pages', '@qatjs/bridge-vue/remote', 'vue', '@vue/runtime-dom', 'dayjs'].map(shareKey)).toEqual(['#q', '#q/deep', '#q/version/live', '#router', '#load/pages', '#bridge-vue/remote', 'vue', '@vue/runtime-dom', 'dayjs'])
  })
  it(`every entry of every @qatjs package (${specs.length}) has its own key, shorter than its name, and the key gives the name back`, () => {
    expect(specs.length).toBeGreaterThan(80)
    const keys = specs.map(shareKey)
    expect(new Set(keys).size).toBe(specs.length)
    for (const [i, s] of specs.entries()) {
      expect(keys[i].startsWith('#'), s).toBe(true)
      expect(keys[i].length, s).toBeLessThan(s.length)
      expect(keyedSpec(keys[i]), s).toBe(s)
    }
    // (no package is called q: #q is the core's alone)
    expect(specs).not.toContain('@qatjs/q')
  })
  it('a module’s imports of shared packages by their keys (qatjs dev), the rest as they are', () => {
    const shared = (s: string) => s.startsWith('@qatjs/') || s === 'vue'
    const code = `import { signal } from '@qatjs/core'\nimport { deep } from "@qatjs/core/deep"\nimport './x.css'\nimport lodash from 'lodash'\nexport * from '@qatjs/router'\nconst m = import('@qatjs/load/pages')\nimport { h } from 'vue'\nconst s = "@qatjs/core in a string"\n`
    expect(keyedImports(code, shared)).toBe(`import { signal } from '#q'\nimport { deep } from "#q/deep"\nimport './x.css'\nimport lodash from 'lodash'\nexport * from '#router'\nconst m = import('#load/pages')\nimport { h } from 'vue'\nconst s = "@qatjs/core in a string"\n`)
  })
  it('qat.json lists each key it uses with its name (for tools; the boot reads imports)', () => {
    const m: any = manifest({ name: 'shell', framework: 'qat' }, { exposes: {}, shared: { '@qatjs/core': { version: '1.0.0', imports: { '#q': 'a.js', '#q/deep': 'b.js' } }, dayjs: { version: '1.11.0', imports: { dayjs: 'c.js' } } } })
    expect(m.keys).toEqual({ '#q': '@qatjs/core', '#q/deep': '@qatjs/core/deep' })
  })
})
