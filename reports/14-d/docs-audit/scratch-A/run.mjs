// Runtime harness: happy-dom globals + compile(.qx) → .mjs with bare Qat imports rewritten to the
// packages' dist entries (package.json exports). Usage: import { load, dom } from './run.mjs'
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(new URL('../../../../', import.meta.url).pathname)
const { Window } = await import(pathToFileURL(join(root, 'node_modules/happy-dom/lib/index.js')).href)
export const win = new Window({ url: 'http://localhost/' })
for (const k of Object.getOwnPropertyNames(win)) {
  if (k in globalThis) continue
  try { globalThis[k] = win[k] } catch {}
}
globalThis.window = win
globalThis.document = win.document
const pkgs = new Map()
for (const d of readdirSync(join(root, 'packages'))) {
  const f = join(root, 'packages', d, 'package.json')
  if (existsSync(f)) { const p = JSON.parse(readFileSync(f, 'utf8')); pkgs.set(p.name, { dir: join(root, 'packages', d), p }) }
}
export function resolveSpec(spec) {
  const parts = spec.split('/')
  const name = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
  const sub = '.' + spec.slice(name.length)
  const e = pkgs.get(name)
  if (!e) return null
  let t = e.p.exports[sub === '.' ? '.' : sub]
  if (!t) throw new Error(`${spec}: not exported`)
  while (typeof t === 'object') t = t.import ?? t.browser ?? t.default
  return pathToFileURL(join(e.dir, t)).href
}
export const rewrite = (code) => code.replace(/(from\s*|import\s*\(?\s*)(['"])((?:@qat\/|qat)[^'"]*)\2/g, (m, kw, q, spec) => { const r = resolveSpec(spec); return r ? `${kw}${q}${r}${q}` : m })
const { compile } = await import(pathToFileURL(join(root, 'packages/compiler/dist/index.js')).href)
mkdirSync(join(root, 'reports/14-d/docs-audit/scratch-A/.out'), { recursive: true })
let n = 0
export async function load(source, filename = 'x.qx') {
  const r = compile(source, { filename })
  if (r.diagnostics.some((d) => d.severity === 'error')) throw new Error('compile: ' + JSON.stringify(r.diagnostics))
  const f = join(root, 'reports/14-d/docs-audit/scratch-A/.out', `m${n++}-${filename.replace(/\W/g, '_')}.mjs`)
  writeFileSync(f, rewrite(r.code))
  return { mod: await import(pathToFileURL(f).href), diagnostics: r.diagnostics, code: r.code }
}
