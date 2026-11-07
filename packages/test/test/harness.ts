// qat/test's own test harness: a component and the local files it imports, compiled for a test
// (compileForTest: recording, effects counted) into test/.out, their bare imports left as they are —
// so the component, qat/test and @qatjs/devtools share one runtime (qat's dist).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { transformSync } from 'esbuild'
import { compileRoutes } from '@qatjs/compiler'
import { compileForTest, countable } from '../src/transform.js'

const out = join(process.cwd(), 'packages/test/test/.out')
const counter = join(process.cwd(), 'packages/test/src/counter.js')
let run = 0
const STARTED = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/**
 * `file` (absolute: a .qx, .tsx, .ts or .js) compiled with what it imports locally; returns the module.
 * `root` names the files in the graph (`src/…` paths relative to it).
 */
export async function load(file: string, root: string): Promise<any> {
  return (await loadAll([file], root))[0]
}

/** several files compiled in one set (a component and the module it imports are the same instances) */
export async function loadAll(files: string[], root: string, options: Record<string, unknown> = {}): Promise<any[]> {
  // (unique across the whole suite, not only among live processes: a recycled pid would write other
  // code to the same paths, and the module runner's transform cache could hand back the old one)
  const id = `${process.pid}-${STARTED}-${++run}`
  const done = new Map<string, string>()
  const emit = (abs: string): string => {
    if (done.has(abs)) return done.get(abs)!
    const target = join(out, id, relative(root, abs)).replace(/\.(qx|tsx|ts|jsx)$/, '.mjs')
    done.set(abs, target)
    const src = readFileSync(abs, 'utf8')
    let code = /\.(qx|tsx|jsx)$/.test(abs)
      ? compileForTest(src, abs, relative(root, abs), counter, options).code
      : /(^|[\\/])routes\.js$/.test(abs)
        ? compileRoutes(src, { filename: abs, record: relative(root, abs) }).code
        : /\.ts$/.test(abs)
          ? countable(transformSync(src, { loader: 'ts', format: 'esm' }).code, counter)
          : src
    code = code
      .replace(/^import ['"][^'"]+\.css['"](?: with \{[^}]*\})?;?\n?/gm, '')
      .replace(/(from |import |import\()(['"])([^'"]+)\2/g, (m, kw, _q, spec) => {
        if (spec === '@qatjs/test/counter') return kw + JSON.stringify(counter)
        if (spec.startsWith('.')) return kw + JSON.stringify(emit(resolve(dirname(abs), spec)))
        return m
      })
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, code)
    return target
  }
  const targets = files.map(emit)
  // (one after the other: two imports of the same module at once — the component's own `import
  // { api }` and the test's — could make two instances of it under load, and a mock on one would
  // miss the calls to the other; the cause of Phase 10 A1's "a click with no effect")
  const mods: any[] = []
  for (const t of targets) mods.push(await import(/* @vite-ignore */ t))
  return mods
}
