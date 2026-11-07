// Additions §1.3 over the .tsx surface: each secondary entry point is reachable only through its
// syntax, and a file using none of them imports from `@qatjs/core` only.
import { describe, expect, it } from 'vitest'
import { compile, ENTRY } from '../../src/index'
import { LIB, PAIRS } from './pairs'

const TRIGGERS: Record<string, string> = {
  [ENTRY.deep]: `import { state } from '@qatjs/core'\nexport default function A() { const o = state({ a: 1 }); return <p>{o().a}</p> }`,
  [ENTRY.collections]: `import { state } from '@qatjs/core'\nexport default function A() { const m = state(new Map()); return <p>{m().size}</p> }`,
  [ENTRY.boundary]: `import { Try } from '@qatjs/core'\nexport default function A() { return <p><Try fallback={<b>y</b>}>x</Try></p> }`,
  [ENTRY.transition]: `export default function A() { return <p transition:fade>x</p> }`,
  [ENTRY.element]: `import { define } from '@qatjs/core'\nexport default function A() { return <p/> }\ndefine('x-a', A)`,
  [ENTRY.props]: `import C from './c'\nexport default function A(p: object) { return <C {...p} /> }`,
  [ENTRY.portal]: `import { Portal } from '@qatjs/core'\nexport default function A() { return <div><Portal>x</Portal></div> }`,
  [ENTRY.dynamic]: `import { Dynamic } from '@qatjs/core'\nexport default function A() { return <div><Dynamic tag="b">x</Dynamic></div> }`,
  [ENTRY.style]: `import './a.css' with { scope: 'component' }\nexport default function A() { return <p/> }`,
  [ENTRY.delta]: `import { state, derived } from '@qatjs/core'\nexport default function A() { const rows = state([{ n: 1 }]); const k = derived(() => rows().filter((r) => r.n > 0).length, { incremental: true }); return <p>{k()}</p> }`,
}
const tsx = (src: string) => compile(src, { filename: '/x/a.tsx', readFile: () => 'p { margin: 0 }' })
const imports = (code: string) => [...code.matchAll(/^import (?:.* from )?'([^']+)'/gm)].map((m) => m[1])
const qatOnly = (list: string[]) => list.filter((s) => s === '@qatjs/core' || s.startsWith('@qatjs/core/'))

describe('.tsx: secondary entry points are reachable only through syntax', () => {
  for (const [entry, src] of Object.entries(TRIGGERS)) {
    it(`${entry} is imported by its syntax`, () => {
      const r = tsx(src)
      expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
      expect(imports(r.code)).toContain(entry)
    })
    it(`${entry} is not imported by any other syntax`, () => {
      for (const [other, s] of Object.entries(TRIGGERS)) {
        if (other === entry || (entry === ENTRY.deep && (other === ENTRY.collections || other === ENTRY.delta))) continue
        expect(imports(tsx(s).code), `${other} sample`).not.toContain(entry)
      }
    })
  }
  it('the corpus: a .tsx file imports exactly the entry points its syntax uses', () => {
    for (const [name, [, src]] of Object.entries(PAIRS)) {
      const used = qatOnly(imports(compile(src, { filename: '/x/p.tsx', readFile: (p) => LIB[p.replaceAll('\\', '/').replace(/^([A-Za-z]:)?\/x\//, '')] }).code))
      const expected = new Set<string>()
      if (/state\((\{|\[|new Map|new Set)|state<[^>]*[A-Z\[{][^>]*>\(|raw\(/.test(src) && !/shallow/.test(src)) expected.add(ENTRY.deep)
      if (/new (Map|Set)/.test(src)) expected.add(ENTRY.collections)
      if (src.includes('<Try')) expected.add(ENTRY.boundary)
      if (src.includes('transition:')) expected.add(ENTRY.transition)
      if (src.includes('define(')) expected.add(ENTRY.element)
      if (src.includes('{...')) expected.add(ENTRY.props)
      if (src.includes('<Portal')) expected.add(ENTRY.portal)
      if (src.includes('<Dynamic')) expected.add(ENTRY.dynamic)
      if (src.includes("scope: 'component'")) expected.add(ENTRY.style)
      if (src.includes('{ incremental: true }')) expected.add(ENTRY.delta)
      // (an import the file writes itself)
      if (src.includes("from '@qatjs/core/collections'")) expected.add('@qatjs/core/collections')
      // (whether the core itself is imported depends on what the file renders)
      const secondary = (list: Iterable<string>) => new Set([...list].filter((s) => s !== '@qatjs/core'))
      expect(secondary(used), name).toEqual(secondary(expected))
    }
  })
  it('a file using none of them imports from qat only', () => {
    const r = tsx(`import { state, derived, If, For } from '@qatjs/core'
export default function A() {
  const n = state(0)
  const d = derived(() => n() * 2)
  return <ul><If when={n() > 1}><li>{d()}</li></If><For each={[1, 2]}>{(x) => <li>{x}</li>}</For></ul>
}`)
    expect(qatOnly(imports(r.code))).toEqual(['@qatjs/core'])
  })
})

describe('imports used only as types go, as TypeScript removes them (no verbatimModuleSyntax)', () => {
  it('in .tsx and .qx: an unmarked type import is not in the output; value imports stay', () => {
    const src = "import { Props, format } from './types'\nimport type { Other } from './other'\nimport { Only } from './only'\nexport default function C(p: Props & Other): Only {\n  return <p>{format(p)}</p>\n}\n"
    for (const f of ['c.tsx', 'c.qx']) {
      const r = compile(src, { filename: f })
      expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
      expect(r.code).toContain("import { format } from './types'")
      expect(r.code).not.toContain('Props')
      expect(r.code).not.toContain("'./only'")
      expect(r.code).not.toContain("'./other'")
    }
  })
  it('in .jsx (no types to be): an unused import stays, as JavaScript keeps it', () => {
    const r = compile("import { unused } from './side'\nexport default function C() {\n  return <p />\n}\n", { filename: 'c.jsx' })
    expect(r.code).toContain("from './side'")
  })
})

describe('style goes through the CSSOM, never an inline style attribute (a strict CSP blocks those, D134)', () => {
  it('static style="…" leaves the template for style.cssText; a string expression sets cssText too', () => {
    for (const f of ['c.qx', 'c.tsx']) {
      const r = compile('export default function C(p: { s: string }) {\n  return <p style="color: red; margin: 0"><b style={p.s}>x</b></p>\n}\n', { filename: f })
      expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
      expect(r.code).not.toMatch(/template\([^)]*style=/)
      expect(r.code).toContain(`.style.cssText = 'color: red; margin: 0'`)
      expect(r.code).toMatch(/prop\(_b\$1\.style, 'cssText', \(\) => \{/)
    }
  })
})
