// Phase 10a (f), D280: the plan `qatjs compress` makes before the build — each component's props no
// call site passes a changing value — and the boundaries where it stops.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { staticPropsPlan } from '../src/static-props.js'

const corpus = join(process.cwd(), 'packages/test/test/optimize/constProps')
const ws = join(import.meta.dirname, '.out/static-props')
const write = (f: string, text: string) => (mkdirSync(dirname(join(ws, f)), { recursive: true }), writeFileSync(join(ws, f), text))
const plan = async () => Object.fromEntries([...(await staticPropsPlan(ws)).plan].map(([f, e]) => [relative(ws, f).replaceAll('\\', '/'), e]))
const CARD = "export default function Card(props) {\n  return <p title={props.title}>{props.title}</p>\n}\n"

describe('the static-props plan', () => {
  beforeEach(() => rmSync(ws, { recursive: true, force: true }))

  it('is the corpus plan the compiler gates read (plan.json)', async () => {
    const made = Object.fromEntries([...(await staticPropsPlan(corpus)).plan].map(([f, e]) => [relative(corpus, f).replaceAll('\\', '/'), e]))
    expect(made).toEqual(JSON.parse(readFileSync(join(corpus, 'plan.json'), 'utf8')))
  })

  it('across files: an imported component, passed literals at every site', async () => {
    write('src/card.qx', CARD)
    write('src/home.qx', "import Card from './card.qx'\nexport default function Home() {\n  return <div><Card title=\"a\" /><Card title=\"b\" /></div>\n}\n")
    expect((await plan())['src/card.qx']).toEqual({ Card: { dynamic: [] } })
  })

  it.each([
    ['a route renders it', 'src/routes.js', "import { router, page } from '@qatjs/router'\nexport default router({ '/': page('./card.qx') })\n"],
    ['a plain module imports it', 'src/registry.js', "export { default as Card } from './card.qx'\n"],
    ['it is imported lazily', 'src/lazy.qx', "export default function L() {\n  const C = import('./card.qx')\n  return <p>{String(!!C)}</p>\n}\n"],
    ['it is used as a value', 'src/value.qx', "import Card from './card.qx'\nexport default function V() {\n  return <Dynamic component={Card} title=\"x\" />\n}\n"],
  ])('off when %s', async (_, file, text) => {
    write('src/card.qx', CARD)
    write('src/home.qx', "import Card from './card.qx'\nexport default function Home() {\n  return <Card title=\"a\" />\n}\n")
    write(file, text)
    expect((await plan())['src/card.qx']).toBeUndefined()
  })

  it('off at a federation expose', async () => {
    write('src/card.qx', CARD)
    write('src/home.qx', "import Card from './card.qx'\nexport default function Home() {\n  return <Card title=\"a\" />\n}\n")
    expect(Object.keys(Object.fromEntries((await staticPropsPlan(ws, { exposes: ['src/card.qx'] })).plan))).not.toContain(join(ws, 'src/card.qx'))
  })

  it('off in .tsx, and for a component no site renders', async () => {
    write('src/card.tsx', "export default function Card(props: { title: string }) {\n  return <p>{props.title}</p>\n}\n")
    write('src/home.qx', "import Card from './card.tsx'\nexport default function Home() {\n  return <Card title=\"a\" />\n}\n")
    expect(await plan()).toEqual({})
  })
})
