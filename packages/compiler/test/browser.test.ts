// The browser build (the playground's engine): one ESM file, no Node APIs, and it compiles
// exactly what the Node build compiles. Runs the built file (pnpm build first).
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseSync } from 'oxc-parser'
import { compile } from '../src/index'

const file = process.cwd() + '/packages/compiler/dist/browser/qat-compiler.js'

describe.skipIf(!existsSync(file))('@qat/compiler/browser', () => {
  it('imports nothing: no Node built-ins, no packages, no files next to it', () => {
    const text = readFileSync(file, 'utf8')
    const { program } = parseSync('qat-compiler.js', text)
    expect(program.body.filter((s: any) => s.type === 'ImportDeclaration' || (s.type.startsWith('Export') && s.source)).map((s: any) => s.source.value)).toEqual([])
    const dynamic: string[] = []
    const visit = (n: any) => {
      if (!n || typeof n !== 'object') return
      if (n.type === 'ImportExpression' && n.source.type === 'Literal') dynamic.push(n.source.value)
      if (n.type === 'CallExpression' && n.callee.name === 'require' && n.arguments[0]?.type === 'Literal') dynamic.push(n.arguments[0].value)
      for (const k in n) if (k !== 'parent') Array.isArray(n[k]) ? n[k].forEach(visit) : typeof n[k] === 'object' && visit(n[k])
    }
    visit(program)
    expect(dynamic).toEqual([])
    expect(text).not.toContain('parser.wasm32-wasip1.wasm')
  })

  it('compiles like the Node build', async () => {
    const browser = await import(/* @vite-ignore */ file)
    const src = 'export default function C({ n }: { n: number }) {\n  let x = state(n)\n  return <p on:click={() => x++}>{x}</p>\n}\n<style>\np { color: red }\n</style>\n'
    const a = browser.compile(src, { filename: 'c.qx' })
    const b = compile(src, { filename: 'c.qx' })
    expect(a.code).toBe(b.code)
    expect(a.diagnostics).toEqual(b.diagnostics)
    expect(browser.check({ 'a.qx': 'export default function A() { return <div className="x" /> }' }).map((d: any) => d.code)).toEqual(['QX-REACT-ATTR'])
  })
})
