// qat/ui's test harness (9b B2): compile a component and what it imports (its helpers, other
// components) against the runtime sources, as the compiler's harness does, and mount it. CSS
// imports are dropped: the theme is the axe suite's business (examples/ui-gallery).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { transformSync } from 'esbuild'
import { compile } from '../../compiler/src/index'
import { ENTRIES, mount } from '../../compiler/test/harness'
const STARTED = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

export { mount }
const components = join(process.cwd(), 'packages/ui/components')
const out = join(process.cwd(), 'packages/ui/test/.out')
let run = 0

/** compile `file` (under components/, .qx/.tsx/.ts) and its local imports; returns the module */
export async function load(file: string): Promise<any> {
  const id = `${process.pid}-${STARTED}-${++run}` // (a recycled pid must not reuse another run's paths)
  const done = new Map<string, string>()
  const emit = (abs: string): string => {
    if (done.has(abs)) return done.get(abs)!
    const target = join(out, id, relative(components, abs)).replace(/\.(qx|tsx|ts)$/, '.mjs')
    done.set(abs, target)
    const src = readFileSync(abs, 'utf8')
    let code: string
    if (abs.endsWith('.ts')) code = transformSync(src, { loader: 'ts', format: 'esm' }).code
    else {
      const r = compile(src, { filename: abs })
      const errors = r.diagnostics.filter((d) => d.severity === 'error')
      if (errors.length) throw new Error(`${relative(components, abs)}: ` + errors.map((d) => `${d.code} ${d.line}:${d.col} ${d.message}`).join('\n'))
      code = r.code
    }
    code = code
      .replace(/^import ['"][^'"]+\.css['"](?: with \{[^}]*\})?;?\n/gm, '')
      .replace(/(from |import )(['"])([^'"]+)\2/g, (m, kw, _q, spec) => {
        if (ENTRIES[spec]) return kw + ENTRIES[spec]
        if (spec.startsWith('.')) return kw + JSON.stringify(emit(resolve(dirname(abs), spec)))
        return m
      })
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, code)
    return target
  }
  return import(/* @vite-ignore */ emit(join(components, file)))
}
