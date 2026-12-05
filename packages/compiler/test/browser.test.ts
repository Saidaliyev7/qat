// The browser build (the playground's engine): one ESM file and the parser's .wasm next to it, no
// Node APIs, and it compiles exactly what the Node build compiles. Runs the built file (pnpm build
// first); here the .wasm bytes are handed over through __QAT_PARSER_WASM__ (Node's fetch has no file:).
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseSync } from 'oxc-parser'
import { compile } from '../src/index'

const file = process.cwd() + '/packages/compiler/dist/browser/qat-compiler.js'
const wasm = process.cwd() + '/packages/compiler/dist/browser/oxc-parser.wasm'

describe.skipIf(!existsSync(file))('@qatjs/compiler/browser', () => {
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
    expect(text).toContain('oxc-parser.wasm') // fetched next to the file, not inlined
    expect(text.length).toBeLessThan(623_000) // (612,247 with the IR's content and macros as data and the roots' expressions, D349–D350; 621,394 with a route function's own reads and the two duplicate-install messages, D372–D373; 622,119 with a ref as an assignment in the shadow and the i18n checks' levels, D374–D375: raised as measured)
  })

  it('compiles like the Node build', async () => {
    ;(globalThis as any).__QAT_PARSER_WASM__ = readFileSync(wasm)
    const browser = await import(/* @vite-ignore */ file)
    const src = 'export default function C({ n }: { n: number }) {\n  let x = state(n)\n  return <p on:click={() => x++}>{x}</p>\n}\n<style>\np { color: red }\n</style>\n'
    const a = browser.compile(src, { filename: 'c.qx' })
    const b = compile(src, { filename: 'c.qx' })
    expect(a.code).toBe(b.code)
    expect(a.diagnostics).toEqual(b.diagnostics)
    expect(browser.check({ 'a.qx': 'export default function A() { return <div className="x" /> }' }).map((d: any) => d.code)).toEqual(['QX-REACT-ATTR'])
  })
})
