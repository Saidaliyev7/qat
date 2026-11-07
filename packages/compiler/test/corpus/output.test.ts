// Corpus: the output contract (main spec §4.7, D2) — readable samples per macro, source maps,
// verbatim copying, determinism, and auto-imported entry points reachable only through syntax.
import { describe, expect, it } from 'vitest'
import { compile, ENTRY } from '../../src/index'
import { codes, qx } from '../harness'

// ------------------------------------------------------------------ samples (reviewable output)

const SAMPLES: Record<string, string> = {
  state: `export default function Counter() {
  let count = state(0)
  let todos = state([{ text: 'milk', done: false }])
  return (
    <button on:click={() => count++}>
      {count} / {todos.length}
    </button>
  )
}`,
  derived: `export default function Total({ items }) {
  let sum = derived(items.reduce((a, x) => a + x.price, 0))
  return <p>Total: {sum}</p>
}`,
  load: `export default function User({ id }) {
  let user = load(({ signal }) => fetch('/api/users/' + id, { signal }).then((r) => r.json()))
  return <p>{if (user.loading)}Loading…{else}{user.data.name}{/if}</p>
}`,
  effect: `export default function Title({ text }) {
  effect(() => {
    document.title = text
  })
  return <h1>{text}</h1>
}`,
  watch: `export default function Search() {
  let query = state('')
  watch(query, (now, before) => console.log(before, '→', now))
  return <input bind:value={query} />
}`,
  mount: `export default function Focus() {
  let input
  mount(() => input.focus())
  unmount(() => console.log('bye'))
  idle(() => console.log('idle'))
  return <input ref={input} />
}`,
  provide: `export const Theme = Symbol('theme')
export default function App({ children }) {
  provide(Theme, 'dark')
  const theme = inject(Theme)
  return <main class={theme}>{children}</main>
}`,
  emits: `export default function Toggle({ value }) {
  let emit = emits<{ 'update:value': boolean; change: [value: boolean, by: string] }>()
  expose({ toggle: () => emit('update:value', !value) })
  return <button on:click={() => emit('change', !value, 'click')}>{value ? 'on' : 'off'}</button>
}`,
  blocks: `export default function List() {
  let todos = state([{ id: 1, text: 'milk', done: false }])
  let filter = state('all')
  return (
    <ul>
      {for (const todo of todos)}
        <li key={todo.id} class:done={todo.done}>
          {switch (filter)}
            {case 'all'}{todo.text}
            {default}…
          {/switch}
        </li>
      {/for}
    </ul>
    <button on:click={() => (filter = 'done')}>done</button>
  )
}`,
  components: `import Card from './card.qx'
export default function Page() {
  let open = state(false)
  let card
  const extra = { id: 'main' }
  return (
    <Card {...extra} title="Hello" bind:open={open} on:close={() => (open = false)} ref={card}>
      <h2 slot="header">Header</h2>
      <p>Body</p>
    </Card>
  )
}`,
  styles: `export default function Badge({ label }) {
  return <span class="badge" transition:fade>{label}</span>
}

<style>
.badge { color: white }
.badge::after { content: '!' }
:global(.dark) .badge { color: black }
</style>`,
}

describe('samples per macro', () => {
  for (const [name, src] of Object.entries(SAMPLES))
    it(name, async () => {
      const r = compile(src, { filename: `${name}.qx` })
      expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
      await expect(r.code).toMatchFileSnapshot(`../__samples__/${name}.js`)
    })
})

// ------------------------------------------------------------------ source maps

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
/** decode mappings → for each generated line, [genCol, srcLine, srcCol][] (0-based) */
function decode(mappings: string) {
  let sl = 0
  let sc = 0
  return mappings.split(';').map((line) => {
    let gc = 0
    return line
      ? line.split(',').map((seg) => {
          const v: number[] = []
          let shift = 0
          let acc = 0
          for (const ch of seg) {
            const d = B64.indexOf(ch)
            acc += (d & 31) << shift
            if (d & 32) shift += 5
            else {
              v.push(acc & 1 ? -(acc >> 1) : acc >> 1)
              acc = 0
              shift = 0
            }
          }
          gc += v[0]
          sl += v[2]
          sc += v[3]
          return [gc, sl, sc]
        })
      : []
  })
}

describe('source maps', () => {
  const src = `export default function A() {
  let n = state(1)
  const label = 'count'
  return <p on:click={() => n++}>{label}: {n}</p>
}`
  const r = compile(src, { filename: 'a.qx' })
  const lines = r.code.split('\n')
  const map = decode(r.map!.mappings)
  const origLine = (needle: string) => {
    const gl = lines.findIndex((l) => l.includes(needle))
    const col = lines[gl].indexOf(needle)
    const segs = map[gl].filter((s) => s[0] <= col)
    return segs[segs.length - 1][1] + 1
  }
  it('is a v3 map with the original source embedded', () => {
    expect(r.map!.version).toBe(3)
    expect(r.map!.sources).toEqual(['a.qx'])
    expect(r.map!.sourcesContent).toEqual([src])
    expect(map.length).toBe(lines.length)
  })
  it('maps copied code to its original line', () => {
    expect(origLine("const label = 'count'")).toBe(3)
    expect(origLine('const n = signal(1)')).toBe(2)
  })
  it('maps generated JSX code to the line of the JSX', () => {
    expect(origLine('_tpl$1()')).toBe(4)
    expect(origLine('n.set(n() + 1)')).toBe(4)
    expect(lines.some((l) => /\(n\.set\(n\(\) \+ 1\), n\(\) - 1\)/.test(l))).toBe(false)
  })
  it('every generated line has a mapping', () => {
    lines.forEach((l, i) => l.trim() && expect(map[i].length).toBeGreaterThan(0))
  })
})

// ------------------------------------------------------------------ verbatim, determinism

describe('output contract', () => {
  it('a module without macros or JSX is copied verbatim', () => {
    const src = `// a helper\nexport function add(a, b) {\n  return a + b // sum\n}\n`
    expect(compile(src, { filename: 'm.qx' }).code).toBe(src)
  })
  it('code around JSX keeps its formatting and comments', () => {
    const out = qx(`/* header */\nexport default function A() {\n  // comment\n  const x   =   1 ;\n  return <p>{x}</p>\n}`).code
    expect(out).toContain('/* header */')
    expect(out).toContain('// comment')
    expect(out).toContain('const x   =   1 ;')
  })
  it('is deterministic', () => {
    const src = SAMPLES.blocks
    expect(compile(src, { filename: 'x.qx' }).code).toBe(compile(src, { filename: 'x.qx' }).code)
  })
  it('only the public runtime API is called', () => {
    const all = Object.values(SAMPLES).map((s) => compile(s, { filename: 'x.qx' }).code).join('\n')
    const imported = [...all.matchAll(/import \{ ([^}]+) \} from '(qat[^']*|@qatjs\/load)'/g)].flatMap((m) => m[1].split(', ').map((n) => n.split(' as ')[0]))
    const PUBLIC = new Set([
      'branch', 'component', 'computed', 'effect', 'inject', 'insert', 'list', 'on', 'onCleanup', 'onMount', 'prop', 'attr', 'provide', 'signal', 'style',
      'template', 'toggleClass', 'u', 'watch', 'deep', 'raw', 'tryCatch', 'transition', 'fade', 'slide', 'mergeProps', 'splitProps', 'css', 'createLoad',
      'untrack', 'batch', 'define', 'Portal', 'Dynamic',
    ])
    for (const name of imported) expect(PUBLIC.has(name), name).toBe(true)
  })
  it('generated names never collide with user names', () => {
    const out = qx(`export default function A() { const _p$1 = 'mine'; let insert = state(1); return <p>{insert}{_p$1}</p> }`).code
    expect(out).toContain("const _p$1 = 'mine'")
    expect(out).toMatch(/insert as _insert\$\d/)
  })
  it('dev and recording builds: an `await` carries its event, `hot.w(hot.k(), await x)`; a plain build keeps it as written', () => {
    const src = `export default function A() {
  let n = state(0)
  let u = load(async () => { const r = await fetch('/x'); n = 2; return r })
  const save = async () => { await fetch('/y'); n = n + 1; return (await (await fetch('/q')).json()).v }
  return <button on:click={async () => { await save(); n = 5 }}>{n}</button>
}`
    const rec = compile(src, { filename: '/app/src/a.qx', record: 'src/a.qx' }).code
    expect(rec).toContain(`const r = hot.w(hot.k(), await fetch('/x')); n.set(2)`)
    expect(rec).toContain(`hot.w(hot.k(), await fetch('/y')); n.set(n() + 1); return (hot.w(hot.k(), await (hot.w(hot.k(), await fetch('/q'))).json())).v`)
    expect(rec).toContain(`async () => { hot.w(hot.k(), await save()); n.set(5) }`)
    expect(compile(src, { filename: '/app/src/a.qx', hmr: true }).code).toContain(`hot.w(hot.k(), await save())`)
    const plain = compile(src, { filename: '/app/src/a.qx' }).code
    expect(plain).not.toContain('hot.')
    expect(plain).toContain(`await (await fetch('/q')).json()`)
  })
})

// ------------------------------------------------------------------ D2: entry points only through syntax

const TRIGGERS: Record<string, string> = {
  [ENTRY.deep]: `export default function A() { let o = state({ a: 1 }); return <p>{o.a}</p> }`,
  [ENTRY.collections]: `export default function A() { let m = state(new Map()); return <p>{m.size}</p> }`,
  [ENTRY.boundary]: `export default function A() { return <p>{try}x{catch}y{/try}</p> }`,
  [ENTRY.transition]: `export default function A() { return <p transition:fade>x</p> }`,
  [ENTRY.element]: `export default function A() { return <p/> }\ndefine('x-a', A)`,
  [ENTRY.props]: `import C from './c.qx'\nexport default function A(p) { return <C {...p} /> }`,
  [ENTRY.portal]: `export default function A() { return <div><Portal>x</Portal></div> }`,
  [ENTRY.dynamic]: `export default function A() { return <div><Dynamic tag="b">x</Dynamic></div> }`,
  [ENTRY.style]: `export default function A() { return <p/> }\n<style>p { margin: 0 }</style>`,
}
const imports = (code: string) => [...code.matchAll(/^import (?:.* from )?'([^']+)'/gm)].map((m) => m[1])

describe('D2: secondary entry points are reachable only through syntax', () => {
  for (const [entry, src] of Object.entries(TRIGGERS)) {
    it(`${entry} is imported by its syntax`, () => expect(imports(qx(src).code)).toContain(entry))
    it(`${entry} is not imported by any other syntax`, () => {
      for (const [other, s] of Object.entries(TRIGGERS)) {
        if (other === entry || (entry === ENTRY.deep && other === ENTRY.collections)) continue
        expect(imports(qx(s).code), `${other} sample`).not.toContain(entry)
      }
      for (const s of Object.values(SAMPLES)) {
        const out = compile(s, { filename: 'x.qx' }).code
        const usesIt =
          (entry === ENTRY.deep && /state\(\[|state\(\{/.test(s)) ||
          (entry === ENTRY.transition && s.includes('transition:')) ||
          (entry === ENTRY.style && s.includes('<style>')) ||
          (entry === ENTRY.props && s.includes('{...'))
        if (!usesIt) expect(imports(out), 'sample').not.toContain(entry)
      }
    })
  }
  it('importing a secondary entry point explicitly in .qx is an error with a fix-it', () => {
    const d = qx(`import { deep } from '@qatjs/core/deep'`).diagnostics[0]
    expect(d.code).toBe('QX-ENTRY-IMPORT')
    expect(d.fix!.edits[0].text).toBe('')
    expect(codes(`import { selector } from '@qatjs/core'`)).toEqual([])
  })
})
