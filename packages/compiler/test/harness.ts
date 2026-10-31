// Test harness: compile .qx sources, load the output against the runtime sources, mount components.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { compile } from '../src/index'
import type { CompileOptions, Diagnostic } from '../src/index'

const root = process.cwd() + '/'
const out = root + 'packages/compiler/test/.out/'
mkdirSync(out, { recursive: true })
const rt = (f: string) => JSON.stringify(root + 'packages/qat/src/' + f)
export const ENTRIES: Record<string, string> = {
  qat: rt('index.ts'),
  'qat/deep': rt('deep.ts'),
  'qat/deep/collections': rt('deep-collections.ts'),
  'qat/boundary': rt('boundary.ts'),
  'qat/transition': rt('transitions.ts'),
  'qat/element': rt('element.ts'),
  'qat/props': rt('props.ts'),
  'qat/portal': rt('portal.ts'),
  'qat/dynamic': rt('dynamic.ts'),
  'qat/style': rt('style.ts'),
  'qat/keep': rt('keep.ts'),
  'qat/schedule': rt('schedule.ts'),
  '@qat/load': JSON.stringify(root + 'packages/compiler/test/load-stub.ts'),
  'qat/events': JSON.stringify(out + 'qat-events.ts'),
  'qat/collections': rt('collections.ts'),
  'qat/collections/delta': JSON.stringify(out + 'qat-delta.ts'),
  'qat/i18n': JSON.stringify(out + 'qat-i18n.ts'),
  '@qat/head': JSON.stringify(out + 'qat-head.ts'),
  'qat/live': JSON.stringify(out + 'qat-live.ts'),
  'qat/secret': rt('secret.ts'),
}
// (qat/events imports `qat`: its copy here imports the runtime sources, so both share one owner tree)
writeFileSync(out + 'qat-events.ts', readFileSync(root + 'packages/qat/src/on.ts', 'utf8').replace(/from 'qat'/, `from ${rt('index.ts')}`))
// (and so do the entries over the core that import `qat`, their own siblings by their source paths)
writeFileSync(out + 'qat-live.ts', readFileSync(root + 'packages/qat/src/live.ts', 'utf8').replace(/from 'qat'/, `from ${rt('index.ts')}`))
writeFileSync(out + 'qat-head.ts', readFileSync(root + 'packages/head/src/index.ts', 'utf8').replace(/from 'qat'/, `from ${rt('index.ts')}`))
for (const [name, file] of [['qat-delta.ts', 'incremental.ts'], ['qat-i18n.ts', 'i18n.ts']])
  writeFileSync(out + name, readFileSync(root + 'packages/qat/src/' + file, 'utf8').replace(/from 'qat'/g, `from ${rt('index.ts')}`).replace(/from '\.\/([\w-]+)'/g, (m, f) => `from ${rt(f + '.ts')}`))

let n = 0

/**
 * The runtime compiled modules run against: the sources with the `@qat/load` stand-in (default),
 * or the built `qat` package with the real `@qat/load` (one module graph: `@qat/load` imports `qat`).
 */
export type Runtime = 'src' | 'packages'
const LOAD_SRC = JSON.stringify(root + 'packages/load/src/index.ts')

export interface Compiled {
  code: string
  diagnostics: Diagnostic[]
  errors: Diagnostic[]
  warnings: Diagnostic[]
}

/** compile one file (no evaluation) */
/**
 * The corpus's fixtures declare a state as the reactive value under test and often never write it:
 * Phase 10a (a) would make it a constant (D279), and the case would test a constant. Likewise a
 * derived read once, which (b) inlines (D281). So both are off here unless a test asks for them;
 * their own tests (corpus/never-written, corpus/inline-derived, optimize) do.
 */
const FIXTURE = { optimize: { constState: false, inlineDerived: false } } satisfies CompileOptions
const withFixture = (options: CompileOptions): CompileOptions => ({ ...options, optimize: { ...FIXTURE.optimize, ...options.optimize } })

export function qx(src: string, options: CompileOptions = {}): Compiled {
  const r = compile(src, { filename: 'case.qx', ...withFixture(options) })
  return {
    code: r.code,
    diagnostics: r.diagnostics,
    errors: r.diagnostics.filter((d) => d.severity === 'error'),
    warnings: r.diagnostics.filter((d) => d.severity === 'warning'),
  }
}

/** diagnostic codes of a source */
export const codes = (src: string, options?: CompileOptions) => qx(src, options).diagnostics.map((d) => d.code)

/**
 * Compile and import `files` (the first is the entry). Imports of other files in the set
 * (`./child.qx`) and of the runtime entry points are rewritten.
 */
export async function load(files: string | Record<string, string>, options: CompileOptions = {}, runtime: Runtime = 'src'): Promise<any> {
  const set = typeof files === 'string' ? { 'main.qx': files } : files
  // unique per worker and call: parallel test files must not overwrite (or reuse cached) modules
  const id = `${process.pid}-${Date.now().toString(36)}-${++n}`
  const outName = (f: string) => `case${id}-${f.replace(/[^\w]/g, '_')}.mjs`
  for (const [name, src] of Object.entries(set)) {
    const r = compile(src, { filename: name, ...withFixture(options) })
    const errors = r.diagnostics.filter((d) => d.severity === 'error')
    if (errors.length) throw new Error(`${name}: ` + errors.map((d) => `${d.code} ${d.line}:${d.col} ${d.message}`).join('\n'))
    // (a dynamic import() too: a component loaded on first render, 10b B1)
    const code = r.code.replace(/(from |import |import\()'([^']+)'/g, (m, kw, spec) => {
      if (runtime === 'packages' && (spec === 'qat' || spec.startsWith('qat/'))) return m
      if (runtime === 'packages' && spec === '@qat/load') return kw + LOAD_SRC
      if (ENTRIES[spec]) return kw + ENTRIES[spec]
      const local = spec.replace(/^\.\//, '')
      if (local in set) return kw + JSON.stringify('./' + outName(local))
      return m
    })
    writeFileSync(out + outName(name), code)
  }
  return import(/* @vite-ignore */ out + outName(Object.keys(set)[0]))
}

/** mount `Comp` with props into a fresh container in document.body */
export async function mount(Comp: any, props: Record<string, unknown> = {}, runtime: Runtime = 'src') {
  const { render, component } = runtime === 'packages' ? await import('qat') : await import('../../qat/src/index')
  const host = document.createElement('div')
  document.body.append(host)
  const dispose = render(() => component(Comp, props) as any, host)
  return {
    host,
    dispose,
    html: () => host.innerHTML.replace(/<!---->/g, '').replace(/ q-\w+=""/g, '').replace(/ q-\w+/g, ''),
    text: () => host.textContent,
    q: (sel: string) => host.querySelector(sel) as HTMLElement,
    all: (sel: string) => [...host.querySelectorAll(sel)] as HTMLElement[],
  }
}

/** compile, import and mount the default export */
export async function app(src: string | Record<string, string>, props: Record<string, unknown> = {}, options?: CompileOptions, runtime: Runtime = 'src') {
  const mod = await load(src, options, runtime)
  return { mod, ...(await mount(mod.default, props, runtime)) }
}
