// Compile .qx/.tsx sources with @qat/compiler, rewrite bare Qat imports to the packages' dist files
// (package.json exports), write them to out/, and give happy-dom globals. `qx(files)` → imported modules.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const root = resolve(new URL('../../../../', import.meta.url).pathname)
const { Window } = await import(pathToFileURL(join(root, 'node_modules/happy-dom/lib/index.js')).href)
export const window = new Window({ url: 'http://localhost/' })
for (const k of Object.getOwnPropertyNames(window))
  if (!(k in globalThis) && !k.startsWith('_')) try { globalThis[k] = window[k] } catch {}
for (const k of ['document', 'customElements', 'HTMLElement', 'Node', 'Element', 'Text', 'Comment', 'DocumentFragment', 'MutationObserver', 'Event', 'CustomEvent', 'location', 'history', 'localStorage', 'sessionStorage', 'HTMLTemplateElement', 'getComputedStyle', 'CSSStyleSheet', 'ShadowRoot', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'KeyboardEvent', 'MouseEvent', 'InputEvent', 'FocusEvent', 'HTMLInputElement', 'HTMLFormElement'])
  try { globalThis[k] = window[k] } catch {}
globalThis.window = globalThis

const pkgs = new Map()
for (const d of readdirSync(join(root, 'packages'))) {
  const f = join(root, 'packages', d, 'package.json')
  if (!existsSync(f)) continue
  const p = JSON.parse(readFileSync(f, 'utf8'))
  pkgs.set(p.name, { dir: join(root, 'packages', d), pkg: p })
}
export function resolveSpec(spec) {
  if (spec === 'qat/test' || spec.startsWith('qat/test/')) spec = '@' + spec
  const parts = spec.split('/')
  const name = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
  const sub = '.' + spec.slice(name.length)
  const p = pkgs.get(name)
  if (!p) return null
  let t = p.pkg.exports?.[sub === '.' ? '.' : sub]
  if (!t) return null
  while (typeof t === 'object') t = t.browser ?? t.import ?? t.default ?? t.node
  return pathToFileURL(join(p.dir, t)).href
}
export const rewrite = (code) =>
  code.replace(/(from\s*|import\s*\(\s*|import\s+)(['"])([^'"]+)\2/g, (m, a, q, s) => {
    const r = s.startsWith('.') || s.startsWith('node:') ? null : resolveSpec(s)
    return r ? `${a}${q}${r}${q}` : m
  })

const { compile } = await import(pathToFileURL(join(root, 'packages/compiler/dist/index.js')).href)
export { compile }
let n = 0
/** files: { 'a.qx': src, ... } → { 'a.qx': module }, plus diagnostics printed */
export async function qx(files, { log = true, options = {} } = {}) {
  const dir = join(root, 'reports/14-d/docs-audit/scratch-C/out', String(++n) + '-' + Date.now())
  mkdirSync(dir, { recursive: true })
  const out = {}
  for (const [name, src] of Object.entries(files)) {
    let code = src
    if (/\.(qx|tsx|jsx)$/.test(name)) {
      const r = compile(src, { filename: name, ...options })
      if (log && r.diagnostics.length) console.log(name, 'diagnostics:', r.diagnostics.map((d) => `${d.code} ${d.severity ?? ''} ${d.message}`).join('\n  '))
      code = r.code
    }
    code = rewrite(code).replace(/(['"])\.\/([\w-]+)\.(qx|tsx|ts|js)\1/g, '$1./$2.$3.mjs$1')
    writeFileSync(join(dir, name + '.mjs'), code)
  }
  for (const name of Object.keys(files)) out[name] = await import(pathToFileURL(join(dir, name + '.mjs')).href)
  return out
}
export const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
export const lib = async (spec) => import(resolveSpec(spec))
