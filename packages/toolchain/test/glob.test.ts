// import.meta.glob (Phase 7b): the expansion (eager, lazy, `import`, `?raw`, negation, arrays, `/`
// from the root), its errors, the same code in dev and compress, and glob.d.ts checked by TypeScript.
// The browser half is examples/build-targets (Playwright, dev and preview).
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'
import { createTransformer } from '../src/transform.js'
import { expandGlobs, globFiles, globRegExp, matchesGlob, writeGlobTypes } from '../src/glob.js'

const root = join(process.cwd(), 'packages/toolchain/test/.out/glob-app')
const write = (file: string, text: string) => (mkdirSync(dirname(join(root, file)), { recursive: true }), writeFileSync(join(root, file), text))
const main = join(root, 'src/main.ts')

beforeAll(() => {
  rmSync(root, { recursive: true, force: true })
  write('package.json', JSON.stringify({ name: 'glob-app', private: true, type: 'module' }))
  write('index.html', '<!doctype html><html><head><meta charset="utf-8"><title>g</title></head><body><script type="module" src="/src/main.ts"></script></body></html>')
  write('src/shapes/square.ts', 'export const area = (s: number): number => s * s\nexport default "square"\n')
  write('src/shapes/circle.ts', 'export const area = (r: number): number => 3 * r * r\nexport default "circle"\n')
  write('src/shapes/skip.ts', 'export const area = 0\nexport default "skip"\n')
  write('src/shapes/deep/tri.ts', 'export const area = (b: number): number => b / 2\nexport default "tri"\n')
  write('src/notes/a.md', 'note A\n')
  write(
    'src/main.ts',
    `const lazy = import.meta.glob('./shapes/*.ts')
const eager = import.meta.glob('./shapes/*.ts', { eager: true })
const names = import.meta.glob('./shapes/**/*.ts', { eager: true, import: 'default' })
const areas = import.meta.glob(['./shapes/*.ts', '!./shapes/skip.ts'], { import: 'area' })
const fromRoot = import.meta.glob('/src/shapes/deep/*.ts', { eager: true, import: 'default' })
const raw = import.meta.glob('./notes/*.md', { query: '?raw', import: 'default', eager: true })
export const out = { lazy: Object.keys(lazy), eager: eager['./shapes/square.ts'].area(3), names: Object.values(names), areas: Object.keys(areas), fromRoot, raw }

// the types (glob.d.ts)
const n: number = eager['./shapes/circle.ts'].area(2)
const s: string = raw['./notes/a.md']
const later: Promise<typeof import('./shapes/square')> = lazy['./shapes/square.ts']()
const name: string = names['./shapes/deep/tri.ts']
// @ts-expect-error: not a file the pattern matches
eager['./shapes/nope.ts']
// @ts-expect-error: a lazy entry is a function, not the module
lazy['./shapes/square.ts'].area
export const types = [n, s, later, name]
`,
  )
})

describe('import.meta.glob: the expansion', () => {
  it('a pattern as a regular expression: *, **, ?, {a,b}, [..]', () => {
    expect(globRegExp('/a/*.ts').test('/a/b.ts')).toBe(true)
    expect(globRegExp('/a/*.ts').test('/a/b/c.ts')).toBe(false)
    expect(globRegExp('/a/**/*.ts').test('/a/c.ts')).toBe(true)
    expect(globRegExp('/a/**/*.ts').test('/a/b/c/d.ts')).toBe(true)
    expect(globRegExp('/a/*.{ts,qx}').test('/a/x.qx')).toBe(true)
    expect(globRegExp('/a/?.[jt]s').test('/a/x.js')).toBe(true)
    expect(globRegExp('/a/?.[jt]s').test('/a/xy.js')).toBe(false)
  })

  it('files by key, sorted, relative to the importer or from the root; negation; the importer left out', () => {
    expect(globFiles('./shapes/*.ts', main, root).map(([k]) => k)).toEqual(['./shapes/circle.ts', './shapes/skip.ts', './shapes/square.ts'])
    expect(globFiles(['./shapes/**/*.ts', '!**/skip.ts'], main, root).map(([k]) => k)).toEqual(['./shapes/circle.ts', './shapes/deep/tri.ts', './shapes/square.ts'])
    expect(globFiles('/src/shapes/deep/*.ts', main, root).map(([k]) => k)).toEqual(['/src/shapes/deep/tri.ts'])
    expect(globFiles('./*.ts', main, root)).toEqual([])
  })

  it('lazy → () => import(…); eager → static imports on the first line; import: name → that export', async () => {
    const { code } = await expandGlobs(readFileSync(main, 'utf8'), main, { root })
    expect(code).toContain(`"./shapes/circle.ts": () => import("./shapes/circle.ts")`)
    expect(code).toMatch(/^import \* as __qat_glob_1_0 from "\.\/shapes\/circle\.ts"; /)
    expect(code).toContain(`import __qat_glob_2_1 from "./shapes/deep/tri.ts"`)
    expect(code).toContain(`"./shapes/square.ts": () => import("./shapes/square.ts").then((m) => m.area)`)
    expect(code).not.toContain('skip.ts").then')
    expect(code).toContain(`"/src/shapes/deep/tri.ts": __qat_glob_4_0`)
    expect(code).toContain(`"./notes/a.md": "note A\\n"`)
    // (lines below the first do not move: source maps and errors keep their places)
    expect(code.split('\n').length).toBe(readFileSync(main, 'utf8').split('\n').length)
  })

  it('arguments that are not literals, unknown options and queries are errors with a place', async () => {
    await expect(expandGlobs('const p = "./x/*"\nimport.meta.glob(p)', main, { root })).rejects.toMatchObject({ code: 'QX-GLOB', line: 2, col: 1 })
    await expect(expandGlobs('import.meta.glob("./x/*", { lazy: true })', main, { root })).rejects.toThrow(/unknown option lazy/)
    await expect(expandGlobs('import.meta.glob("./x/*", { query: "?url" })', main, { root })).rejects.toThrow(/not supported/)
    await expect(expandGlobs('import.meta.glob("x/*")', main, { root })).rejects.toThrow(/must start with/)
  })

  it('dev knows which module to re-run when a file appears or goes', async () => {
    const { globs } = await expandGlobs(readFileSync(main, 'utf8'), main, { root })
    expect(matchesGlob(globs, main, root, join(root, 'src/shapes/new.ts'))).toBe(true)
    expect(matchesGlob(globs, main, root, join(root, 'src/other/new.ts'))).toBe(false)
    expect(matchesGlob([{ patterns: ['./shapes/*.ts', '!./shapes/skip.ts'] }], main, root, join(root, 'src/shapes/skip.ts'))).toBe(false)
  })
})

describe('import.meta.glob: dev and compress run the same code', () => {
  it('qatjs dev serves the expansion; an error is the overlay’s QX-GLOB', async () => {
    const tx = createTransformer({ root, env: { names: { public: [], private: [] }, client: {}, runtime: [] } })
    const { code } = await tx.transform(main)
    expect(code).toContain('() => import("./shapes/circle.ts")')
    write('src/bad.ts', 'import.meta.glob(String(1))\n')
    await expect(tx.transform(join(root, 'src/bad.ts'))).rejects.toMatchObject({ diagnostics: [expect.objectContaining({ code: 'QX-GLOB', line: 1 })] })
    rmSync(join(root, 'src/bad.ts'))
  })

  it('qatjs compress: the values at run time (a file imported eagerly too is in the importer: one chunk)', async () => {
    const r = await compress({ root, out: 'dist', log: null })
    expect(r.chunks.map((c) => c.file)).toEqual([expect.stringMatching(/^main-/)])
    const entry = r.chunks.find((c) => c.entry)!
    const mod = await import(join(root, 'dist/assets', entry.file))
    expect(mod.out).toMatchObject({ lazy: ['./shapes/circle.ts', './shapes/skip.ts', './shapes/square.ts'], eager: 9, names: ['circle', 'tri', 'skip', 'square'], areas: ['./shapes/circle.ts', './shapes/square.ts'], fromRoot: { '/src/shapes/deep/tri.ts': 'tri' }, raw: { './notes/a.md': 'note A\n' } })
  }, 30_000)
})

describe('import.meta.glob: types (glob.d.ts)', () => {
  it('each literal pattern gets its exact record: TypeScript accepts the reads and rejects a missing key', async () => {
    const text = await writeGlobTypes(root)
    expect(text).toContain(`"./shapes/square.ts": typeof import("./src/shapes/square")`)
    expect(text).toContain(`"./notes/a.md": unknown`)
    // (the project's own tsc, TypeScript 6 or 7: what the app's editor and `qatjs check` see)
    const pkgJSON = createRequire(join(root, 'package.json')).resolve('typescript/package.json')
    const tsc = join(dirname(pkgJSON), JSON.parse(readFileSync(pkgJSON, 'utf8')).bin.tsc)
    writeFileSync(join(root, 'tsconfig.glob.json'), JSON.stringify({ compilerOptions: { strict: true, noEmit: true, target: 'es2022', module: 'esnext', moduleResolution: 'bundler', lib: ['es2022', 'dom'], types: [], allowImportingTsExtensions: true }, files: [main, join(root, 'glob.d.ts')] }))
    const r = spawnSync(process.execPath, [tsc, '-p', join(root, 'tsconfig.glob.json')], { encoding: 'utf8' })
    expect(r.stdout + r.stderr).toBe('')
  }, 30_000)

  it('no glob in the app: no glob.d.ts', async () => {
    const other = join(root, '../glob-none')
    rmSync(other, { recursive: true, force: true })
    mkdirSync(join(other, 'src'), { recursive: true })
    writeFileSync(join(other, 'src/a.ts'), 'export const a = 1\n')
    expect(await writeGlobTypes(other)).toBe(null)
  })
})
