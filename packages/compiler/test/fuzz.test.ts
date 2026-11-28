// The compiler under random sources (D358): the repository's own components, each broken at
// random — a piece cut out, a token put in, two pieces swapped, the end cut off — by a seeded
// generator. Whatever it is given, compile() answers: diagnostics, never a throw, and in time.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compile } from '../src/index'

const rng = (seed: number) => () => {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const files = (dir: string, ext: string, out: string[] = []): string[] => {
  for (const n of readdirSync(dir)) {
    if (n === 'node_modules' || n === 'dist' || n.startsWith('.') || n === 'test-results') continue
    const f = join(dir, n)
    if (statSync(f).isDirectory()) files(f, ext, out)
    else if (n.endsWith(ext)) out.push(f)
  }
  return out
}
const TOKENS = ['{if (x)}', '{else}', '{else if (y)}', '{/if}', '{for (const a of b)}', '{/for}', '{switch (x)}', '{case 1}', '{default}', '{/switch}', '{try}', '{catch (e)}', '{/try}', '<', '>', '</', '/>', '{', '}', '(', ')', '`', "'", '"', '${', '<style>', '</style>', '<div', '</div>', 'state(', 'derived(', 'load(', 'effect(', 'watch(', 'mount(', 'let ', 'export default function ', 'return ', '=>', '=', ':', '|', 'on:click|', 'bind:value=', 'class:', 'style:', 'ref=', '...', '//', '/*', '*/', '\n', '\u0000', '﻿', '😀', 'ə', '&amp;', '&#x110000;', '<!--', '-->', 'await ', 'async ', 'import ', 'from ', '@', '#', '\\']

/** `src`, broken once */
const broken = (src: string, r: () => number): string => {
  const at = () => Math.floor(r() * (src.length + 1))
  const n = () => 1 + Math.floor(r() * r() * 60)
  const k = Math.floor(r() * 6)
  const i = at()
  if (k === 0) return src.slice(0, i) + src.slice(i + n())
  if (k === 1) return src.slice(0, i) + TOKENS[Math.floor(r() * TOKENS.length)] + src.slice(i)
  if (k === 2) return src.slice(0, i)
  if (k === 3) {
    const j = at()
    const [a, b] = i < j ? [i, j] : [j, i]
    return src.slice(0, a) + src.slice(b, b + 20) + src.slice(a + 20, b) + src.slice(a, a + 20) + src.slice(b + 20)
  }
  if (k === 4) return src.slice(0, i) + src.slice(i, i + n()).repeat(2) + src.slice(i)
  return src.slice(0, i) + String.fromCodePoint(Math.floor(r() * 0x30)) + src.slice(i + 1)
}

// (500 of each in the suite, beside its other files; QAT_FUZZ=20000 for a long run alone)
const RUNS = Number(process.env.QAT_FUZZ ?? 500)
for (const [ext, root] of [['.qx', 'packages/ui/components'], ['.tsx', 'packages/ui/components'], ['.qx', 'examples/shop/src']] as const)
  describe(`compile() answers whatever it is given: ${RUNS} broken ${ext} files of ${root} (D358)`, () => {
    const sources = files(join(process.cwd(), root), ext).sort().map((f) => [f, readFileSync(f, 'utf8')] as const)
    it('never throws, and answers in time', () => {
      const r = rng(ext.length * 1000 + root.length)
      const thrown: string[] = []
      const slow: string[] = []
      for (let i = 0; i < RUNS; i++) {
        const [file, src] = sources[Math.floor(r() * sources.length)]
        let code = src
        for (let k = 1 + Math.floor(r() * 3); k--; ) code = broken(code, r)
        const t = performance.now()
        try {
          compile(code, { filename: file })
        } catch (e) {
          thrown.push(`#${i} ${file.split('/').slice(-2).join('/')}: ${String((e as Error)?.message ?? e).split('\n')[0].slice(0, 140)}`)
          if (process.env.QAT_FUZZ_SAVE) writeFileSync(`${process.env.QAT_FUZZ_SAVE}/throw-${ext.slice(1)}-${i}${ext}`, code)
        }
        if (performance.now() - t > 3000) slow.push(`#${i} ${file}: ${Math.round(performance.now() - t)} ms`)
      }
      expect(thrown).toEqual([])
      expect(slow).toEqual([])
    }, 600_000)
  })

describe('what the fuzz found (D358)', () => {
  it('a control component without the prop it needs is its error, not a throw: <For> with no each, <Switch> with no on, <Case> with no value', () => {
    const codes = (body: string) => compile(`import { For, If, Switch, Case, Default } from '@qatjs/core'\nexport default function A(p: { xs: string[] }) { return ${body} }`, { filename: 'a.tsx' }).diagnostics.filter((d) => d.severity === 'error').map((d) => d.code)
    expect(codes('<ol><For>{(t) => <li>{t}</li>}</For></ol>')).toContain('QX-CONTROL-PROPS')
    expect(codes('<ol><For items={p.xs}>{(t) => <li>{t}</li>}</For></ol>')).toContain('QX-CONTROL-PROPS')
    expect(codes('<Switch><Case value={1}><b>x</b></Case></Switch>')).toContain('QX-CONTROL-PROPS')
    expect(codes('<Switch on={p.xs.length}><Case><b>x</b></Case><Default><i>y</i></Default></Switch>')).toContain('QX-CONTROL-PROPS')
    expect(codes('<If><b>x</b></If>')).toContain('QX-CONTROL-PROPS')
  })
})

