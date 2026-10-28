// qat/test's own test harness: a component and the local files it imports, compiled for a test
// (compileForTest: recording, effects counted) into test/.out, their bare imports left as they are —
// so the component, qat/test and @qat/devtools share one runtime (qat's dist).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { transformSync } from 'esbuild'
import { compileRoutes } from '@qat/compiler'
import { compileForTest, countable } from '../src/transform.js'

const out = join(process.cwd(), 'packages/test/test/.out')
const counter = join(process.cwd(), 'packages/test/src/counter.js')
let run = 0

/**
 * `file` (absolute: a .qx, .tsx, .ts or .js) compiled with what it imports locally; returns the module.
 * `root` names the files in the graph (`src/…` paths relative to it).
 */
export async function load(file: string, root: string): Promise<any> {
  return (await loadAll([file], root))[0]
}

/** several files compiled in one set (a component and the module it imports are the same instances) */
export async function loadAll(files: string[], root: string): Promise<any[]> {
  const id = `${process.pid}-${++run}`
  const done = new Map<string, string>()
  const emit = (abs: string): string => {
    if (done.has(abs)) return done.get(abs)!
    const target = join(out, id, relative(root, abs)).replace(/\.(qx|tsx|ts|jsx)$/, '.mjs')
    done.set(abs, target)
    const src = readFileSync(abs, 'utf8')
    let code = /\.(qx|tsx|jsx)$/.test(abs)
      ? compileForTest(src, abs, relative(root, abs), counter).code
      : /(^|[\\/])routes\.js$/.test(abs)
        ? compileRoutes(src, { filename: abs, record: relative(root, abs) }).code
        : /\.ts$/.test(abs)
          ? countable(transformSync(src, { loader: 'ts', format: 'esm' }).code, counter)
          : src
    code = code
      .replace(/^import ['"][^'"]+\.css['"](?: with \{[^}]*\})?;?\n?/gm, '')
      .replace(/(from |import |import\()(['"])([^'"]+)\2/g, (m, kw, _q, spec) => {
        if (spec === '@qat/test/counter') return kw + JSON.stringify(counter)
        if (spec.startsWith('.')) return kw + JSON.stringify(emit(resolve(dirname(abs), spec)))
        return m
      })
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, code)
    return target
  }
  const targets = files.map(emit)
  return Promise.all(targets.map((t) => import(/* @vite-ignore */ t)))
}
