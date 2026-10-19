// `qat check` end to end: the real binary, the compiler's checks and TypeScript together.
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const bin = process.cwd() + '/packages/toolchain/bin/qat.js'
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

describe('qat check', () => {
  it('reports TypeScript and protocol errors at .qx locations and exits 1', () => {
    const r = run('check', dir, '--json')
    expect(r.code).toBe(1)
    expect(JSON.parse(r.out).map((d: any) => `${d.file}:${d.line}:${d.col} ${d.code}`)).toEqual(['app.qx:4:22 TS2322', 'app.qx:4:28 QX-EVENT-UNDECLARED'])
  })

  it('--no-types runs the compiler checks only', () => {
    const r = run('check', dir, '--no-types', '--json')
    expect(JSON.parse(r.out).map((d: any) => d.code)).toEqual(['QX-EVENT-UNDECLARED'])
  })

  it('a clean project exits 0', () => {
    const r = run('check', process.cwd() + '/packages/language/test/lib')
    expect(r.code).toBe(0)
    expect(r.out).toContain('6 files, 0 errors, 0 warnings')
  })
})
