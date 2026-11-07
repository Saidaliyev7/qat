// Corpus: accessibility diagnostics (additions §6.1) — QX-A11Y-*, on .qx and .tsx, with fix-its,
// per-line suppression and package.json#qat.lint; none of them fires on qat/ui.
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { compile, type Diagnostic } from '../../src/index'

const qx = (body: string) => `export default function A() {\n  return (\n    ${body}\n  )\n}\n`
const tsx = (body: string) => `import { state } from '@qatjs/core'\nexport default function A() {\n  const n = state(0)\n  return (\n    ${body}\n  )\n}\n`
const a11y = (src: string, filename = 'case.qx', lint?: Record<string, 'off' | 'warn' | 'error'>) =>
  compile(src, { filename, lint }).diagnostics.filter((d) => d.code.startsWith('QX-A11Y-'))
const codes = (src: string, filename?: string, lint?: Record<string, 'off' | 'warn' | 'error'>) => a11y(src, filename, lint).map((d) => d.code)
/** apply a diagnostic's first fix-it */
const applyFix = (src: string, d: Diagnostic) => {
  let out = src
  for (const e of [...d.fix!.edits].sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end)
  return out
}

interface Case {
  code: string
  severity: 'error' | 'warning'
  lint: string
  fires: string[]
  quiet: string[]
  /** the fix-it's inserted/replacing text */
  fix: string
  /** the fix-it is a placeholder to fill in (a name only you know): applied, the warning stays, with
   * no fix-it again (so `eslint --fix` stops); filled, it is quiet (14 D) */
  placeholder?: true
}

const CASES: Case[] = [
  {
    code: 'QX-A11Y-ALT',
    severity: 'error',
    lint: 'a11y-alt',
    fires: ['<img src="/logo.png" />', '<p><img src={src} /></p>'],
    quiet: ['<img src="/logo.png" alt="Qat" />', '<img src="/bg.png" alt="" />', '<img src={src} alt={label} />'],
    fix: ' alt=""',
  },
  {
    code: 'QX-A11Y-NAME',
    severity: 'warning',
    lint: 'a11y-name',
    fires: ['<button on:click={go}></button>', '<a href="/home"><img src="/i.svg" alt="" /></a>', '<button><svg viewBox="0 0 1 1"><path d="M0 0" /></svg></button>', '<button>  </button>'],
    quiet: [
      '<button>Save</button>',
      '<button>{label}</button>',
      '<button aria-label="Close" />',
      '<button aria-labelledby="t" />',
      '<button title="Close" />',
      '<a href="/home"><img src="/i.svg" alt="Home" /></a>',
      '<a href="/home"><Icon /></a>',
      '<a href="/home"><span>Home</span></a>',
      '<a on:click={go} />',
      '<button>{children}</button>',
    ],
    fix: ' aria-label=""',
    placeholder: true,
  },
  {
    code: 'QX-A11Y-CLICK',
    severity: 'warning',
    lint: 'a11y-click',
    fires: ['<div on:click={go}>Open</div>', '<li on:click|stop={go}>x</li>', '<img src="/a.png" alt="A" on:click={go} />', '<span on:click={go} on:mouseover={go}>x</span>'],
    quiet: [
      '<button on:click={go}>Open</button>',
      '<div role="button" tabindex="0" on:click={go}>Open</div>',
      '<div on:click={go} on:keydown={go}>Open</div>',
      '<li on:click={go} on:keyup={go}>x</li>',
      '<my-card on:click={go} />',
      '<Card on:click={go} />',
      '<label on:click={go}>x</label>',
    ],
    fix: ' role="button" tabindex="0"',
  },
  {
    code: 'QX-A11Y-LABEL',
    severity: 'warning',
    lint: 'a11y-label',
    fires: ['<input />', '<form><select><option>a</option></select></form>', '<textarea />', '<input type="email" />', '<p><label for="a">A</label><input id="b" /></p>'],
    quiet: [
      '<input type="hidden" name="t" />',
      '<input type="submit" />',
      '<input type="button" value="Go" />',
      '<input type="reset" />',
      '<input type="image" src="/go.png" alt="Go" />',
      '<input aria-label="Search" />',
      '<input aria-labelledby="h" />',
      '<input title="Search" />',
      '<label>Name <input /></label>',
      '<label><span>Email</span>{if (x)}<input type="email" />{/if}</label>',
      '<p><label for="name">Name</label><input id="name" /></p>',
      '<p><input id="n" /><label for="n">Name</label></p>',
      '<select aria-label="Country"><option>DE</option></select>',
      '<input type={kind} />',
    ],
    fix: ' aria-label=""',
    placeholder: true,
  },
  {
    code: 'QX-A11Y-TABINDEX',
    severity: 'warning',
    lint: 'a11y-tabindex',
    fires: ['<div tabindex="1">x</div>', '<span tabindex={3}>x</span>'],
    quiet: ['<div tabindex="0">x</div>', '<div tabindex="-1">x</div>', '<div tabindex={-1}>x</div>', '<div tabindex={i}>x</div>'],
    fix: '"0"',
  },
]
// the .tsx form of the same cases (no blocks in .tsx: <If> instead)
const toTsx = (s: string) => s.replace('{if (x)}', '<If when={x}>').replace('{/if}', '</If>').replace('on:click|stop', 'on:click')
const TSX_IMPORT = (s: string) => (s.includes('<If') ? tsx(s).replace("import { state }", "import { state, If }") : tsx(s))

for (const c of CASES) {
  describe(c.code, () => {
    for (const body of c.fires) {
      it(`fires: ${body}`, () => {
        const ds = a11y(qx(body))
        expect(ds.map((d) => d.code)).toEqual([c.code])
        expect(ds[0].severity).toBe(c.severity)
      })
    }
    for (const body of c.quiet) it(`does not fire: ${body}`, () => expect(codes(qx(body))).toEqual([]))

    it('the fix-it gives code that no longer fires', () => {
      for (const body of c.fires) {
        const src = qx(body)
        const [d] = a11y(src)
        expect(d.fix!.edits.map((e) => e.text)).toEqual([c.fix])
        const fixed = applyFix(src, d)
        if (c.placeholder) {
          expect(a11y(fixed).map((x) => [x.code, !!x.fix]), fixed).toEqual([[c.code, false]])
          expect(codes(fixed.replace('aria-label=""', 'aria-label="Close"')), fixed).toEqual([])
          continue
        }
        expect(codes(fixed), fixed).toEqual([])
        expect(compile(fixed, { filename: 'case.qx' }).diagnostics.filter((x) => x.severity === 'error')).toEqual([])
      }
    })

    it('suppressed by a comment on the line above (the code or the lint name), not elsewhere', () => {
      const body = c.fires[0]
      expect(codes(qx(`<div>\n      {/* qat-ignore ${c.code} */}\n      ${body}\n    </div>`))).toEqual([])
      expect(codes(qx(`<div>\n      {/* qat-ignore ${c.lint} */}\n      ${body}\n    </div>`))).toEqual([])
      // another code, or two lines up: still reported
      expect(codes(qx(`<div>\n      {/* qat-ignore QX-REACTIVE-ARG */}\n      ${body}\n    </div>`))).toEqual([c.code])
      expect(codes(qx(`<div>\n      {/* qat-ignore ${c.code} */}\n\n      ${body}\n    </div>`))).toEqual([c.code])
      // .tsx: the same JSX comment
      expect(codes(tsx(`<div>\n      {/* qat-ignore ${c.code} */}\n      ${toTsx(body)}\n    </div>`), 'case.tsx')).toEqual([])
    })

    it('configured by package.json#qat.lint', () => {
      expect(codes(qx(c.fires[0]), 'case.qx', { [c.lint]: 'off' })).toEqual([])
      const raised = a11y(qx(c.fires[0]), 'case.qx', { [c.lint]: 'error' })
      expect(raised.map((d) => [d.code, d.severity])).toEqual([[c.code, 'error']])
    })

    it('.tsx: the same cases', () => {
      for (const body of c.fires) {
        const src = TSX_IMPORT(toTsx(body))
        const ds = a11y(src, 'case.tsx')
        expect(ds.map((d) => d.code), body).toEqual([c.code])
        const fixed = applyFix(src, ds[0])
        expect(codes(c.placeholder ? fixed.replace('aria-label=""', 'aria-label="Close"') : fixed, 'case.tsx')).toEqual([])
        if (c.placeholder) expect(codes(fixed, 'case.tsx')).toEqual([c.code])
      }
      for (const body of c.quiet) expect(codes(TSX_IMPORT(toTsx(body)), 'case.tsx'), body).toEqual([])
    })
  })
}

describe('QX-A11Y-* in general', () => {
  it('a label for an id that no control has does not label another control', () => {
    expect(codes(qx('<p><label for="a">A</label><input id="b" /></p>'))).toEqual(['QX-A11Y-LABEL'])
  })
  it('a control with a computed id is not checked for a label: a <label for> in another component can name it (9b B2)', () => {
    expect(codes(qx('<p><input id={id} /></p>'))).toEqual([])
    expect(codes(qx('<p><input id="x" /></p>'))).toEqual(['QX-A11Y-LABEL'])
  })
  it('a control given to a component with a label is that component’s to label (<Field label><textarea /></Field>, 9c B1)', () => {
    expect(codes(qx('<Field name="note" label="Note"><textarea /></Field>'))).toEqual([])
    expect(codes(qx('<Panel title="Note"><textarea /></Panel>'))).toEqual(['QX-A11Y-LABEL'])
  })
  it('an element with a spread (in .tsx) is not checked: its attributes are unknown', () => {
    expect(codes(tsx('<button {...props} />'), 'case.tsx')).toEqual([])
  })
  it('the diagnostic points at the element (at on:click / tabindex for those) and says what to do', () => {
    const [d] = a11y(qx('<button></button>'))
    expect([d.line, d.col, d.message]).toEqual([3, 6, 'This <button> has no accessible name, so assistive technology announces nothing'])
    const [c] = a11y(qx('<div on:click={go}>x</div>'))
    expect([c.line, c.col]).toEqual([3, 10])
  })
  it('qat-ignore takes several codes', () => {
    expect(codes(qx('<div>\n      {/* qat-ignore QX-A11Y-CLICK, QX-A11Y-TABINDEX */}\n      <div on:click={go} tabindex="2">x</div>\n    </div>'))).toEqual([])
  })
  it('an <img> without alt is an error: the file does not compile', () => {
    const r = compile(qx('<img src="/a.png" />'), { filename: 'case.qx' })
    expect(r.code).toBe('')
  })
})

describe('qat/ui', () => {
  const dir = process.cwd() + '/packages/ui/components/'
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.qx'))
  it('has components', () => expect(files.length).toBeGreaterThan(0))
  it('every component compiles with no QX-A11Y-* diagnostic', () => {
    for (const f of files) expect(codes(readFileSync(dir + f, 'utf8'), f).map((x) => `${f} ${x}`)).toEqual([])
  })
})

describe('docs/components.md', () => {
  it('its accessibility examples report nothing (the suppressed one included)', () => {
    const md = readFileSync(process.cwd() + '/docs/components.md', 'utf8')
    const section = md.slice(md.indexOf('## Accessibility'))
    const blocks = [...section.matchAll(/```jsx\n([\s\S]*?)```/g)].map((m) => m[1])
    expect(blocks.length).toBe(2)
    for (const b of blocks) expect(codes(b)).toEqual([])
  })
})
