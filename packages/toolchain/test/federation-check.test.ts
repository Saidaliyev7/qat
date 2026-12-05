// `qatjs federate check` (D371): what a shell's templates and modules use of its remotes, the
// classifier (each change by what the shell uses: compatible, incompatible, unknown), and whole
// builds — a remote built twice against a shell built once, through the command.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { compile } from '@qatjs/compiler'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { main } from '../src/cli.js'
import { type Finding, classify, exposeCalls, fit, offered, resultOf, templateUses, typeChange } from '../src/federation-check.js'

const uses = (src: string, file = 'src/home.qx') => templateUses(src, file, compile(src, { filename: '/app/' + file, ir: true }).meta)

describe('what a shell uses: its templates', () => {
  it('each custom element: the props passed (a literal’s value, null for a computed one), the events, its place', () => {
    const r = uses(`export default function Home(props) {
  let stars = state(2)
  return (
    <main>
      <p>{stars}</p>
      <pay-button
        amount={stars}
        max={5}
        autoApply={true}
        label="Pay now"
        class="big"
        aria-label="pay"
        on:paid={(e) => (stars = e.detail)}
        on:update:open={() => {}}
      />
      <pay-badge tone="loud" />
      <qat-outlet />
    </main>
  )
}`)
    expect(r.elements).toEqual({
      'pay-button': [{ at: 'src/home.qx:6', props: { max: 5, autoApply: true, label: 'Pay now', amount: null }, events: ['paid', 'update:open'] }],
      'pay-badge': [{ at: 'src/home.qx:16', props: { tone: 'loud' }, events: [] }],
    })
    expect(r.unknown).toEqual([])
  })
  it('a spread is `open`; an element inside a block is found; a .tsx file too', () => {
    const r = uses(`export default function Home(props) {
  let on = state(true)
  return (
    <main>
      {if (on)}<pay-button {...props.rest} amount={1} />{/if}
    </main>
  )
}`)
    expect(r.elements['pay-button']).toEqual([{ at: 'src/home.qx:5', props: { amount: 1 }, events: [], open: true }])
    const t = uses(`import { signal } from '@qatjs/core'\nexport function A() {\n  const s = signal(1)\n  return <div><pay-button amount={s} on:paid={() => {}} /></div>\n}`, 'src/a.tsx')
    expect(t.elements['pay-button']).toEqual([{ at: 'src/a.tsx:4', props: { amount: null }, events: ['paid'] }])
  })
  it('<Dynamic>: a literal tag is that element; a component is not one; a name computed at run time is unknown, with its place', () => {
    const r = uses(`import Card from './card.qx'
export default function Home(props) {
  let tag = state('pay-button')
  return (
    <main>
      <Dynamic component="pay-badge" tone={props.tone} />
      <Dynamic component={Card} />
      <Dynamic component={tag} />
    </main>
  )
}`)
    expect(r.elements).toEqual({ 'pay-badge': [{ at: 'src/home.qx:6', props: { tone: null }, events: [] }] })
    expect(r.unknown).toEqual([{ at: 'src/home.qx:8', what: '<Dynamic component={tag}>: the element is named at run time' }])
  })
})

describe('what a shell uses: remote() and expose()', () => {
  it('literals name the expose; a remote or a module computed at run time is unknown; a comment and another package’s call are not read', () => {
    const src = `import { expose, remote } from '@qatjs/federate'
// remote('docs', './routes') in a comment
export default router({
  '/pay/**': remote('pay', './routes', { ssr: 'import' }),
  '/acc/**': remote('account'),
  '/x/**': remote(name, './routes'),
})
export const receipt = () => expose('pay', './receipt')
export const any = (m) => expose('pay', m)
`
    expect(exposeCalls(src, 'src/routes.js')).toEqual({
      exposes: [
        { remote: 'pay', key: './routes', at: 'src/routes.js:4' },
        { remote: 'account', key: './routes', at: 'src/routes.js:5' },
        { remote: 'pay', key: './receipt', at: 'src/routes.js:8' },
      ],
      unknown: [
        { at: 'src/routes.js:6', what: 'remote(…): the remote is named at run time' },
        { remote: 'pay', at: 'src/routes.js:9', what: "expose('pay', …): the module is named at run time" },
      ],
    })
    expect(exposeCalls(`const x = remote('pay', './routes')`, 'a.js')).toEqual({ exposes: [], unknown: [] })
  })
})

describe('typeChange: as far as a type’s text says', () => {
  it('unions of primitives and literals are compared; any and unknown take everything', () => {
    expect(typeChange('number', 'number')).toBe('same')
    expect(typeChange("'a' | 'b'", `"b" | 'a'`)).toBe('same')
    expect(typeChange('number', 'number | string')).toBe('wider')
    expect(typeChange("'a' | 'b'", 'string')).toBe('wider')
    expect(typeChange('number | string', 'number')).toBe('narrower')
    expect(typeChange('boolean', 'true')).toBe('narrower')
    expect(typeChange('number', 'string')).toBe('other')
    expect(typeChange('number', 'unknown')).toBe('wider')
    expect(typeChange(undefined, 'number')).toBe('narrower')
    expect(typeChange(undefined, 'any')).toBe('same')
  })
  it('an object, an array, a named or a generic type is not decided (null) unless its text is the same', () => {
    expect(typeChange('Order[]', 'Order[]')).toBe('same')
    expect(typeChange('Order[]', 'OrderRow[]')).toBeNull()
    expect(typeChange('{ id: string }', '{ id: string; n?: number }')).toBeNull()
    expect(typeChange('number', 'Amount')).toBeNull()
  })
})

// the classifier: a shell that uses <pay-button> (two places) and mounts ./routes; <pay-table> is not used
const button = { props: { amount: { type: 'number' }, tone: { type: "'plain' | 'loud'" } }, events: { paid: 'number', cancel: 'undefined' } }
const table = { props: { rows: { type: 'Order[]' } }, events: { select: 'Order' } }
const home = { at: 'src/home.qx:12', props: { amount: null, tone: 'loud' }, events: ['paid'] }
const cart = { at: 'src/cart.qx:7', props: { amount: 5 }, events: [] }
const shellUses = { exposes: { './routes': ['src/routes.js:4'] }, elements: { 'pay-button': [home, cart] }, unknown: [] }
const was = { exposes: ['./routes', './elements'], elements: { 'pay-button': button, 'pay-table': table }, facts: true }
type Change = { exposes?: string[]; button?: any; table?: any; units?: string[]; facts?: boolean; elements?: any }
const run = (change: Change = {}, o: { uses?: any; was?: any; core?: any } = {}) =>
  classify({
    name: 'pay',
    shell: 'shop@a17',
    uses: o.uses === undefined ? shellUses : o.uses,
    was: o.was === undefined ? was : o.was,
    now: {
      exposes: change.exposes ?? ['./routes', './elements'],
      elements: change.elements !== undefined ? change.elements : { ...('button' in change ? (change.button ? { 'pay-button': change.button } : {}) : { 'pay-button': button }), ...('table' in change ? (change.table ? { 'pay-table': change.table } : {}) : { 'pay-table': table }) },
      facts: change.facts ?? true,
      units: change.units ?? ['list'],
      framework: 'qat',
    },
    core: o.core ?? null,
  })
const lines = (f: Finding[]) => f.map((x) => `${x.verdict}: ${x.text}`)

describe('classify: a change, by what the shell uses', () => {
  it('nothing changed: no finding, compatible', () => {
    expect(run()).toEqual([])
    expect(resultOf(run())).toBe('compatible')
  })
  it('an optional prop, an event, an element, an expose added: compatible', () => {
    const f = run({ exposes: ['./routes', './elements', './receipt'], button: { props: { ...button.props, currency: { type: 'string' } }, events: { ...button.events, refund: 'number' } }, elements: undefined })
    expect(lines(f)).toEqual(['compatible: the expose `./receipt` was added', 'compatible: <pay-button>: an optional prop `currency` was added', 'compatible: <pay-button>: an event `refund` was added'])
    expect(lines(run({ elements: { 'pay-button': button, 'pay-table': table, 'pay-badge': { props: {}, events: {} } } }))).toEqual(['compatible: <pay-badge> was added'])
    expect(resultOf(f)).toBe('compatible')
  })
  it('a component the shell does not use changed, or went: compatible', () => {
    expect(lines(run({ table: { props: { items: { type: 'Row[]', required: true } }, events: {} } }))).toEqual(['compatible: <pay-table> changed; shop@a17 does not use it'])
    expect(lines(run({ table: null }))).toEqual(['compatible: <pay-table> was removed; shop@a17 does not use it'])
    expect(lines(run({ exposes: ['./routes'] }))).toEqual(['compatible: the expose `./elements` was removed; shop@a17 does not load it'])
  })
  it('a component the shell uses removed (or renamed), an expose it mounts removed: incompatible, with the places', () => {
    const f = run({ button: null, elements: undefined })
    expect(lines(f)).toEqual(['incompatible: src/home.qx:12, src/cart.qx:7 use <pay-button>; the new build does not define it'])
    expect(f[0].at).toEqual(['src/home.qx:12', 'src/cart.qx:7'])
    expect(lines(run({ exposes: ['./pages', './elements'] }))).toEqual(['incompatible: src/routes.js:4 loads `./routes`; the new build does not expose it', 'compatible: the expose `./pages` was added'])
    // (a bridged remote's element is named after the remote: known to be its own without any earlier contract)
    expect(lines(run({ elements: {} }, { was: null }))).toEqual(['incompatible: src/home.qx:12, src/cart.qx:7 use <pay-button>; the new build does not define it'])
  })
  it('a prop the shell passes removed: incompatible; one it does not pass: compatible', () => {
    expect(lines(run({ button: { props: { amount: { type: 'number' } }, events: button.events } }))).toEqual(['incompatible: src/home.qx:12 passes `tone` to <pay-button>; the new build does not take it'])
    const quiet = { ...shellUses, elements: { 'pay-button': [cart] } }
    expect(lines(run({ button: { props: { amount: { type: 'number' } }, events: button.events } }, { uses: quiet }))).toEqual(['compatible: <pay-button>: the prop `tone` was removed; shop@a17 does not pass it'])
  })
  it('a new required prop the shell does not pass, or one that became required: incompatible; one every place passes: compatible', () => {
    expect(lines(run({ button: { props: { ...button.props, currency: { type: 'string', required: true } }, events: button.events } }))).toEqual(['incompatible: <pay-button>: `currency` is a new required prop; src/home.qx:12, src/cart.qx:7 do not pass it'])
    expect(lines(run({ button: { props: { amount: { type: 'number' }, tone: { type: "'plain' | 'loud'", required: true } }, events: button.events } }))).toEqual(['incompatible: <pay-button>: `tone` is now required; src/cart.qx:7 does not pass it'])
    expect(lines(run({ button: { props: { amount: { type: 'number', required: true }, tone: button.props.tone }, events: button.events } }))).toEqual(['compatible: <pay-button>: `amount` is now required; shop@a17 passes it'])
  })
  it('an event the shell listens to removed: incompatible; one it does not listen to: compatible', () => {
    expect(lines(run({ button: { props: button.props, events: { cancel: 'undefined' } } }))).toEqual(['incompatible: src/home.qx:12 listens to `paid` on <pay-button>; the new build does not offer it'])
    expect(lines(run({ button: { props: button.props, events: { paid: 'number' } } }))).toEqual(['compatible: <pay-button>: the event `cancel` was removed; shop@a17 does not listen to it'])
  })
  it('a prop’s type: widened is compatible; narrowed is incompatible for a computed value, and decided by its value for a literal', () => {
    expect(lines(run({ button: { props: { amount: { type: 'number | string' }, tone: button.props.tone }, events: button.events } }))).toEqual(['compatible: <pay-button>: the type of `amount` was widened from `number` to `number | string`'])
    // (home passes a computed amount; cart passes 5)
    expect(lines(run({ button: { props: { amount: { type: '5 | 10' }, tone: button.props.tone }, events: button.events } }))).toEqual(['incompatible: <pay-button>: the type of `amount` was narrowed from `number` to `5 | 10`; src/home.qx:12 passes a value computed at run time'])
    expect(lines(run({ button: { props: { amount: { type: 'string' }, tone: button.props.tone }, events: button.events } }))).toEqual([
      'incompatible: src/cart.qx:7 passes 5 as `amount` to <pay-button>; the new build takes `string`',
      'incompatible: <pay-button>: the type of `amount` was narrowed from `number` to `string`; src/home.qx:12 passes a value computed at run time',
    ])
    // (tone is passed as the literal 'loud' alone: a narrowing that still takes it is compatible, one that does not is not)
    expect(lines(run({ button: { props: { amount: button.props.amount, tone: { type: "'loud'" } }, events: button.events } }))).toEqual(["compatible: <pay-button>: the type of `tone` was narrowed from `'plain' | 'loud'` to `'loud'`; what shop@a17 passes still fits"])
    expect(lines(run({ button: { props: { amount: button.props.amount, tone: { type: "'plain'" } }, events: button.events } }))).toEqual(['incompatible: src/home.qx:12 passes "loud" as `tone` to <pay-button>; the new build takes `\'plain\'`'])
  })
  it('a type that cannot be compared (an object, a named type) is unknown — for a prop the shell passes; compatible for one it does not', () => {
    const rows = { ...shellUses, elements: { 'pay-table': [{ at: 'src/orders.qx:3', props: { rows: null }, events: ['select'] }] } }
    const f = run({ table: { props: { rows: { type: 'OrderRow[]' } }, events: { select: 'OrderRow' } } }, { uses: rows })
    expect(lines(f)).toEqual([
      'unknown: <pay-table>: the type of `rows` changed from `Order[]` to `OrderRow[]`, which cannot be compared (only unions of primitives and literals are); src/orders.qx:3 passes it',
      'unknown: <pay-table>: what `select` carries changed from `Order` to `OrderRow`, which cannot be compared; src/orders.qx:3 listens to it',
    ])
    expect(resultOf(f)).toBe('unknown')
    expect(lines(run({ table: { props: { rows: { type: 'OrderRow[]' } }, events: table.events } }))).toEqual(['compatible: <pay-table> changed; shop@a17 does not use it'])
  })
  it('what an event carries: more is incompatible for a listener, less is compatible', () => {
    expect(lines(run({ button: { props: button.props, events: { paid: 'number | string', cancel: 'undefined' } } }))).toEqual(['incompatible: <pay-button>: `paid` carried `number` and now carries `number | string`; src/home.qx:12 listens to it'])
    expect(lines(run({ button: { props: button.props, events: { paid: '1 | 2', cancel: 'undefined' } } }))).toEqual(['compatible: <pay-button>: `paid` carries less (`1 | 2`, was `number`)'])
  })
  it('runtime units: one the shell’s trimmed core leaves out is incompatible (the boot’s rule); a full core takes any', () => {
    const core = { trimmed: ['transition', 'list.index'], events: ['click'] }
    expect(lines(run({ units: ['list', 'transition', 'events.delegated:click', 'events.delegated:keydown'] }, { core }))).toEqual([
      'incompatible: the new build needs the unit `transition`; shop@a17\'s core does not carry it (rebuild shop, or build it with --full-core)',
      'incompatible: the new build needs the unit `events.delegated:keydown`; shop@a17\'s core does not carry it (rebuild shop, or build it with --full-core)',
    ])
    expect(run({ units: ['transition'] }, { core: { version: '1.0.0' } })).toEqual([])
  })
})

describe('classify: unknown is a verdict', () => {
  it('a dynamic use is reported with its place, never taken as compatible', () => {
    const f = run({}, { uses: { ...shellUses, unknown: [{ at: 'src/x.qx:12', what: '<Dynamic component={tag}>: the element is named at run time' }] } })
    expect(lines(f)).toEqual(['unknown: 1 dynamic use of pay could not be followed (src/x.qx:12: <Dynamic component={tag}>: the element is named at run time)'])
    expect(f[0].at).toEqual(['src/x.qx:12'])
    expect(resultOf(f)).toBe('unknown')
  })
  it('spread props: unknown where a prop was removed or is newly required; nothing where the props did not change', () => {
    const spread = { ...shellUses, elements: { 'pay-button': [{ at: 'src/home.qx:12', props: { amount: null }, events: [], open: true }] } }
    expect(run({}, { uses: spread })).toEqual([])
    expect(lines(run({ button: { props: { amount: { type: 'number' }, currency: { type: 'string', required: true } }, events: button.events } }, { uses: spread }))).toEqual([
      'unknown: src/home.qx:12 spreads props onto <pay-button>: whether `tone`, which was removed, is among them cannot be followed',
      'unknown: src/home.qx:12 spreads props onto <pay-button>: whether `currency`, which is required, is among them cannot be followed',
    ])
  })
  it('a shell built before `consumes` was written: unknown — and the units are still checked', () => {
    const f = run({ units: ['transition'] }, { uses: null, core: { trimmed: ['transition'] } })
    expect(f.map((x) => x.verdict + ':' + x.code)).toEqual(['incompatible:unit', 'unknown:unrecorded'])
  })
  it('a remote built before required props were marked, or one that does not say its units: unknown', () => {
    expect(run({ facts: false }).map((x) => x.code)).toEqual(['required-unmarked'])
    const f = classify({ name: 'pay', shell: 'shop', uses: shellUses, was, now: { exposes: was.exposes, elements: was.elements, facts: true, framework: 'qat' }, core: { trimmed: ['transition'] } })
    expect(f.map((x) => x.verdict + ':' + x.code)).toEqual(['unknown:units-unrecorded'])
  })
  it('no earlier contract (the remote was not read when the shell was built): what the new build requires is still decided; the rest is unknown', () => {
    const f = run({ button: { props: { amount: { type: 'number' }, currency: { type: 'string', required: true } }, events: { done: 'number' } } }, { was: null })
    expect(f.map((x) => `${x.verdict}:${x.code}`)).toEqual(['incompatible:prop-required', 'unknown:undeclared', 'unknown:undeclared', 'unknown:types-unread'])
    expect(f[1].text).toBe('src/home.qx:12 passes `tone` to <pay-button>, which the new build does not declare; whether an earlier build did is not known')
  })
  it('a contract the new build names and that cannot be read: unknown', () => {
    expect(run({ elements: null }).map((x) => x.code)).toEqual(['contract-unread'])
  })
})

describe('offered: a contract from custom-elements.json', () => {
  it('each element’s props (type, required) and events (what the CustomEvent carries)', () => {
    const cem = { modules: [{ declarations: [{ customElement: true, tagName: 'pay-button', members: [{ kind: 'field', name: 'amount', type: { text: 'number' }, required: true }, { kind: 'field', name: 'tone' }, { kind: 'method', name: 'focus' }], events: [{ name: 'paid', type: { text: 'CustomEvent<number>' } }, { name: 'x' }] }, { kind: 'class', name: 'NotAnElement' }] }] }
    expect(offered(cem)).toEqual({ 'pay-button': { props: { amount: { type: 'number', required: true }, tone: {} }, events: { paid: 'number', x: 'unknown' } } })
  })
})

describe('fit: two qat.json', () => {
  const shell = { manifest: { name: 'shop', build: 'a17a17a17a17', exposes: {}, shared: { '@qatjs/core': { version: '1.2.0', imports: { '#q': 'q.js' } } }, consumes: { version: 1, remotes: { pay: { url: 'https://pay.example/qat.json', build: 'b41b41b41b41', offered: ['./routes'], elements: {}, exposes: { './routes': ['src/routes.js:4'] }, unknown: [] } }, elements: {}, unknown: [] } } }
  const remote = (m: object = {}) => ({ manifest: { name: 'pay', build: 'b42b42b42b42', framework: 'qat', exposes: { './routes': 'r.js' }, shared: { '@qatjs/core': { version: '1.3.0', imports: { '#q': 'q.js' } } }, uses: [], ...m }, elements: {} })
  it('names both builds and the build to keep (the one the shell was built against, or --running)', () => {
    expect(fit(shell, remote())).toEqual({ remote: { name: 'pay', build: 'b42b42b42b42' }, shell: { name: 'shop', build: 'a17a17a17a17' }, running: 'b41b41b41b41', result: 'compatible', findings: [] })
    expect(fit(shell, remote(), { manifest: { name: 'pay', build: 'b40b40b40b40', exposes: { './routes': 'r.js' } }, elements: {} }).running).toBe('b40b40b40b40')
  })
  it('a singleton on another major is the boot’s error, before the deploy', () => {
    const r = fit(shell, remote({ shared: { '@qatjs/core': { version: '2.0.0', imports: { '#q': 'q.js' } } } }))
    expect(lines(r.findings)).toEqual(['incompatible: @qatjs/core must have one major version on the page: shop has 1.2.0, pay has 2.0.0'])
  })
  it('a remote the shell does not name, a `consumes` of a newer form: unknown', () => {
    expect(fit(shell, remote({ name: 'docs' })).findings.map((f) => f.code)).toEqual(['not-a-remote'])
    expect(fit({ manifest: { ...shell.manifest, consumes: { version: 2 } } }, remote()).findings.map((f) => f.code)).toEqual(['unrecorded'])
    expect(fit({ manifest: { ...shell.manifest, consumes: undefined } }, remote()).result).toBe('unknown')
  })
})

// whole builds: a Qat remote that defines <pay-button> and exposes its routes, built three times;
// a shell built once against the first, its manifests served as a deployed remote's are
describe('qatjs federate check, end to end', () => {
  const out = join(process.cwd(), 'packages/toolchain/test/.out')
  const write = (root: string, files: Record<string, string>) => {
    for (const [f, c] of Object.entries(files)) mkdirSync(join(root, f, '..'), { recursive: true }), writeFileSync(join(root, f), c)
  }
  const logged: string[] = []
  afterEach(() => vi.restoreAllMocks())
  /** the command, its exit code and what it printed */
  const qatjs = async (...args: string[]) => {
    logged.length = 0
    vi.spyOn(console, 'log').mockImplementation((s) => void logged.push(String(s)))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const code = await main(args)
    vi.restoreAllMocks()
    return { code, text: logged.join('\n') }
  }
  const button = (props: string, events: string, body: string) => `export default function PayButton(${props}) {\n  let emit = emits<${events}>()\n  return ${body}\n}\n`

  it('a shell records what it uses; a build that only adds fits; one that drops an event the shell listens to, needs a prop it does not pass and a unit its core left out does not', async () => {
    const pay = join(out, 'fit-pay')
    const shop = join(out, 'fit-shop')
    rmSync(pay, { recursive: true, force: true })
    rmSync(shop, { recursive: true, force: true })
    write(pay, {
      'package.json': JSON.stringify({ name: 'fit-pay', private: true, type: 'module', dependencies: { '@qatjs/core': '*', '@qatjs/router': '*' } }),
      'qat.federate.js': `export default { name: 'pay', exposes: { './routes': './src/routes.js', './elements': './src/elements.js' } }\n`,
      'src/routes.js': `import { page } from '@qatjs/router'\nexport default { '/': page('./checkout.qx') }\n`,
      'src/checkout.qx': `export default function Checkout() {\n  return <p>Checkout</p>\n}\n`,
      'src/elements.js': `import { define } from '@qatjs/core/element'\nimport PayButton from './pay-button.qx'\ndefine('pay-button', PayButton)\n`,
      'src/pay-button.qx': button(`{ amount, tone = 'plain' }: { amount: number; tone?: 'plain' | 'loud' }`, `{ paid: [amount: number]; cancel: [] }`, `<button class={tone} on:click={() => emit('paid', amount)}>Pay {amount}</button>`),
    })
    expect((await qatjs('federate', pay)).code).toBe(0)
    const first = JSON.parse(readFileSync(join(pay, 'dist/qat.json'), 'utf8'))
    expect(first.facts).toBe(1)
    expect(offered(JSON.parse(readFileSync(join(pay, 'dist/custom-elements.json'), 'utf8')))).toEqual({ 'pay-button': { props: { amount: { type: 'number', required: true }, tone: { type: "'plain' | 'loud'" } }, events: { paid: 'number', cancel: 'undefined' } } })

    // the first build, deployed: the shell is built against it
    const server = createServer((req, res) => {
      const f = join(pay, 'dist', String(req.url).slice(1))
      existsSync(f) ? res.writeHead(200, { 'content-type': 'application/json' }).end(readFileSync(f)) : res.writeHead(404).end()
    })
    await new Promise<void>((done) => server.listen(0, 'localhost', done))
    const url = `http://localhost:${(server.address() as any).port}/qat.json`
    try {
      write(shop, {
        'package.json': JSON.stringify({ name: 'fit-shop', private: true, type: 'module', dependencies: { '@qatjs/core': '*', '@qatjs/router': '*', '@qatjs/federate': '*' } }),
        'index.html': '<!doctype html><html><head></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>',
        'qat.federate.js': `export default { name: 'shop', remotes: { pay: '${url}' } }\n`,
        'src/main.js': `import { render } from '@qatjs/core'\nimport { expose } from '@qatjs/federate'\nimport routes from './routes.js'\nexpose('pay', './elements')\nrender(routes, document.getElementById('app'))\n`,
        'src/routes.js': `import { page, router } from '@qatjs/router'\nimport { remote } from '@qatjs/federate'\nexport default router({\n  '/': page('./home.qx'),\n  '/pay/**': remote('pay', './routes'),\n})\n`,
        'src/home.qx': `export default function Home() {\n  let total = state(10)\n  let paid = state(0)\n  return (\n    <main>\n      <pay-button amount={total} tone="loud" on:paid={(e) => (paid = e.detail)} />\n      <p>{paid}</p>\n      <button on:click={() => total++}>+</button>\n    </main>\n  )\n}\n`,
      })
      expect((await qatjs('federate', shop)).code).toBe(0)
      const m = JSON.parse(readFileSync(join(shop, 'dist/qat.json'), 'utf8'))
      expect(m.consumes).toEqual({
        version: 1,
        remotes: {
          pay: {
            url,
            exposes: { './elements': ['src/main.js:4'], './routes': ['src/routes.js:5'] },
            unknown: [],
            build: first.build,
            contract: first.contract,
            facts: 1,
            offered: ['./routes', './elements'],
            elements: { 'pay-button': { props: { amount: { type: 'number', required: true }, tone: { type: "'plain' | 'loud'" } }, events: { paid: 'number', cancel: 'undefined' } } },
          },
        },
        elements: { 'pay-button': [{ at: 'src/home.qx:6', props: { tone: 'loud', amount: null }, events: ['paid'] }] },
        unknown: [],
      })
      expect(m.shared['@qatjs/core'].trimmed).toContain('transition')

      // the shell built by its build script, `qatjs compress`: the same record — it wrote none, and
      // every remote then checked as unknown (D375)
      expect((await qatjs('compress', shop, '--out', 'dist-compress')).code).toBe(0)
      const viaCompress = JSON.parse(readFileSync(join(shop, 'dist-compress/qat.json'), 'utf8'))
      expect(viaCompress.consumes).toEqual(m.consumes)
      expect(viaCompress.build).toBeTruthy()
      const fits = await qatjs('federate', 'check', '--shell', join(shop, 'dist-compress'), '--json')
      expect(JSON.parse(fits.text)).toMatchObject({ result: 'compatible', checks: [{ remote: { name: 'pay' }, findings: [] }] })

      // the build the shell was built against fits it — read where it is deployed, with no --remote
      const same = await qatjs('federate', 'check', '--shell', join(shop, 'dist'), '--json')
      expect(same.code).toBe(0)
      expect(JSON.parse(same.text)).toMatchObject({ schema: 1, result: 'compatible', checks: [{ remote: { name: 'pay' }, shell: { name: 'shop' }, findings: [] }] })

      // a build that only adds: an optional prop, an event
      write(pay, { 'src/pay-button.qx': button(`{ amount, tone = 'plain', currency = 'AZN' }: { amount: number; tone?: 'plain' | 'loud'; currency?: string }`, `{ paid: [amount: number]; cancel: []; refund: [amount: number] }`, `<button class={tone} on:click={() => emit('paid', amount)}>Pay {amount} {currency}</button>`) })
      expect((await qatjs('federate', pay, '--out', 'dist-next')).code).toBe(0)
      const adds = await qatjs('federate', 'check', '--shell', join(shop, 'dist'), '--remote', join(pay, 'dist-next'))
      expect(adds.code).toBe(0)
      expect(adds.text).toMatch(/^pay@\w{7} → shop@\w{7}\ncompatible {4}<pay-button>: an optional prop `currency` was added\ncompatible {4}<pay-button>: an event `refund` was added\nresult {8}compatible — pay@\w{7} fits shop@\w{7}$/)

      // a build that breaks the shell three ways
      write(pay, {
        'src/pay-button.qx': button(`{ amount, tone = 'plain', currency }: { amount: number; tone?: 'plain' | 'loud'; currency: string }`, `{ done: [amount: number]; cancel: [] }`, `<button class={tone} transition:fade on:click={() => emit('done', amount)}>Pay {amount} {currency}</button>`),
      })
      expect((await qatjs('federate', pay, '--out', 'dist-bad')).code).toBe(0)
      const bad = await qatjs('federate', 'check', '--shell', join(shop, 'dist/qat.json'), '--remote', join(pay, 'dist-bad'), '--json')
      expect(bad.code).toBe(1)
      const r = JSON.parse(bad.text)
      expect(r.result).toBe('incompatible')
      expect(r.checks[0].running).toBe(first.build)
      expect(r.checks[0].findings.map((f: Finding) => `${f.verdict}: ${f.text}`)).toEqual([
        'compatible: <pay-button>: an event `done` was added',
        expect.stringMatching(/^incompatible: the new build needs the unit `transition`; shop@\w{7}'s core does not carry it/),
        'incompatible: <pay-button>: `currency` is a new required prop; src/home.qx:6 does not pass it',
        'incompatible: src/home.qx:6 listens to `paid` on <pay-button>; the new build does not offer it',
      ])
      const text = await qatjs('federate', 'check', '--shell', join(shop, 'dist'), '--remote', join(pay, 'dist-bad'))
      expect(text.text).toMatch(new RegExp(`result {8}incompatible — keep pay@${first.build.slice(0, 7)} for shop@\\w{7}$`))

      // a use that cannot be followed: unknown — 0, and 1 with --strict
      const file = join(shop, 'dist/qat.json')
      writeFileSync(file, JSON.stringify({ ...m, consumes: { ...m.consumes, unknown: [{ at: 'src/x.qx:12', what: '<Dynamic component={tag}>: the element is named at run time' }] } }))
      const loose = await qatjs('federate', 'check', '--shell', file, '--remote', join(pay, 'dist-next'))
      expect(loose.code).toBe(0)
      expect(loose.text).toContain('unknown       1 dynamic use of pay could not be followed (src/x.qx:12: <Dynamic component={tag}>: the element is named at run time)')
      expect(loose.text).toMatch(/result {8}unknown — /)
      expect((await qatjs('federate', 'check', '--shell', file, '--remote', join(pay, 'dist-next'), '--strict')).code).toBe(1)
      // (a build that cannot be read is no verdict: 2)
      expect((await qatjs('federate', 'check', '--shell', file, '--remote', join(pay, 'nowhere'))).code).toBe(2)
    } finally {
      server.close()
    }
  }, 120_000)
})
