// `qatjs check` end to end: the real binary, the compiler's checks and TypeScript together.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const bin = process.cwd() + '/packages/toolchain/bin/qatjs.js'
const dir = process.cwd() + '/packages/toolchain/test/.out/check/'
const run = (...args: string[]) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, [bin, ...args], { encoding: 'utf8' }) }
  } catch (e: any) {
    return { code: e.status as number, out: e.stdout as string }
  }
}

rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
writeFileSync(dir + 'child.qx', `export default function Child({ n }: { n: number }) {\n  return <p>{n}</p>\n}\n`)
writeFileSync(dir + 'app.qx', `import Child from './child.qx'\nexport default function App() {\n  let s = state('a')\n  return <div><Child n={s} on:pick={() => 1} /></div>\n}\n`)

describe('qatjs check', () => {
  it('reports TypeScript and protocol errors at .qx locations and exits 1', () => {
    const r = run('check', dir, '--json')
    expect(r.code).toBe(1)
    expect(JSON.parse(r.out).diagnostics.map((d: any) => `${d.file}:${d.line}:${d.col} ${d.code}`)).toEqual(['app.qx:4:22 TS2322', 'app.qx:4:28 QX-EVENT-UNDECLARED'])
  }, 30_000) // (a whole `qatjs check` with types: TypeScript 7's native server starts slower on a Windows runner than 5 s allow)

  it('--no-types runs the compiler checks only', () => {
    const r = run('check', dir, '--no-types', '--json')
    expect(JSON.parse(r.out).diagnostics.map((d: any) => d.code)).toEqual(['QX-EVENT-UNDECLARED'])
  })

  it('--no-types checks classes and tokens against the stylesheets too, as a full check does (14 D, docs audit)', () => {
    const app = dir + 'styles/'
    mkdirSync(app + 'src', { recursive: true })
    writeFileSync(app + 'index.html', '<!doctype html><script type="module" src="/src/main.js"></script>\n')
    writeFileSync(app + 'src/main.js', "import App from './app.qx'\n")
    writeFileSync(app + 'src/app.qx', 'export default function App() {\n  return <p class="badge bdage">hi</p>\n}\n\n<style>\n.badge { color: var(--nope); }\n</style>\n')
    expect(JSON.parse(run('check', app, '--no-types', '--json').out).diagnostics.map((d: any) => d.code)).toEqual(['QX-CLASS-UNKNOWN', 'QX-TOKEN-UNKNOWN'])
  })

  it('--json is versioned (@qatjs/schemas check v1): $schema and version, the diagnostics under their key', () => {
    const out = JSON.parse(run('check', dir, '--no-types', '--json').out)
    expect(Object.keys(out)).toEqual(['$schema', 'version', 'diagnostics'])
    expect(out).toMatchObject({ $schema: 'https://qat.dev/schema/check/v1.json', version: 1 })
  })

  it('--json=1 is --json', () => {
    expect(JSON.parse(run('check', dir, '--no-types', '--json=1').out)).toEqual(JSON.parse(run('check', dir, '--no-types', '--json').out))
  })

  it('--json=0 prints the v0 bare array for one minor version (upgrade ledger: check-json-envelope), with a notice on stderr', () => {
    const r = spawnSync(process.execPath, [bin, 'check', dir, '--no-types', '--json=0'], { encoding: 'utf8' })
    expect(r.status).toBe(1) // (the same exit code as --json: an error was found)
    const out = JSON.parse(r.stdout)
    expect(Array.isArray(out)).toBe(true)
    expect(out).toEqual(JSON.parse(run('check', dir, '--no-types', '--json').out).diagnostics)
    expect(r.stderr).toMatch(/--json=0: the v0 array is deprecated and removed in 0\.10\.0/)
  })

  it('--json takes 0 or 1, nothing else', () => {
    const r = spawnSync(process.execPath, [bin, 'check', dir, '--json=2'], { encoding: 'utf8' })
    expect(r.status).toBe(2)
    expect(r.stderr).toContain('--json=2: --json takes --json=0 or --json=1')
  })

  it('--json carries the accessibility diagnostics and their fix-its; package.json#qat.lint turns them off', () => {
    const a = process.cwd() + '/packages/toolchain/test/.out/check-a11y/'
    rmSync(a, { recursive: true, force: true })
    mkdirSync(a, { recursive: true })
    writeFileSync(a + 'close.qx', `export default function Close() {\n  return <button on:click={() => 1}></button>\n}\n`)
    writeFileSync(a + 'field.tsx', `import { state } from '@qatjs/core'\nexport default function Field() {\n  const v = state('')\n  return <input bind:value={v} />\n}\n`)
    const r = run('check', a, '--json')
    expect(r.code).toBe(0) // warnings only
    expect(JSON.parse(r.out).diagnostics.map((d: any) => `${d.file}:${d.line}:${d.col} ${d.code} ${d.severity} ${d.fix.edits[0].text}`)).toEqual([
      'close.qx:2:11 QX-A11Y-NAME warning  aria-label=""',
      'field.tsx:4:11 QX-A11Y-LABEL warning  aria-label=""',
    ])
    writeFileSync(a + 'package.json', JSON.stringify({ qat: { lint: { 'a11y-name': 'off', 'a11y-label': 'off' } } }))
    expect(JSON.parse(run('check', a, '--json').out).diagnostics).toEqual([])
  }, 30_000) // (two `qatjs check` processes with TypeScript: about 2 s, over 5 s on a loaded machine)

  it('--json carries QX-ARROW-SOURCE (watch/derived given an arrow, D162) with its fix-it', () => {
    const a = process.cwd() + '/packages/toolchain/test/.out/check-arrow/'
    rmSync(a, { recursive: true, force: true })
    mkdirSync(a, { recursive: true })
    writeFileSync(a + 'count.qx', `export default function Count() {\n  let n = state(0)\n  let twice = derived(() => n * 2)\n  watch(() => n, (now) => console.log(now))\n  return <p>{twice}</p>\n}\n`)
    const r = run('check', a, '--no-types', '--json')
    expect(r.code).toBe(1)
    expect(JSON.parse(r.out).diagnostics.map((d: any) => `${d.file}:${d.line}:${d.col} ${d.code} ${d.severity} ${d.fix.edits[0].text}`)).toEqual([
      'count.qx:3:23 QX-ARROW-SOURCE error n * 2',
      'count.qx:4:9 QX-ARROW-SOURCE error n',
    ])
  })

  it('a clean project exits 0', () => {
    const r = run('check', process.cwd() + '/packages/language/test/lib')
    expect(r.code).toBe(0)
    expect(r.out).toContain('6 files, 0 errors, 0 warnings')
  }, 30_000)
})
