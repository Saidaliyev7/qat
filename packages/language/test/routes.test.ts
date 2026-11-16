// Typed routes through `qatjs check`: links to no route and wrong helper params are type errors.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkAll } from '../src'

const dir = process.cwd() + '/packages/language/test/.routes/'
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir + 'pages/users', { recursive: true })
const files: Record<string, string> = {
  'routes.js': `import { router, page } from '@qatjs/router'
export default router({
  '/': page('./pages/home.qx'),
  '/users/:id': page('./pages/users/detail.qx'),
})
`,
  'pages/home.qx': `import { to } from '../routes.js'
export default function Home() {
  return <nav>
    <a href="/users/7">ok</a>
    <a href={to.users.detail({ id: 7 })}>ok</a>
    <a href="https://example.com">external</a>
    <a href="#top">hash</a>
    <a href="/userz/7">typo</a>
    <a href={to.users.detail({})}>missing id</a>
    <a href="/#reviews">a route with a fragment</a> <a href="/?page=2">and a query</a>
  </nav>
}
`,
  'pages/users/detail.qx': `export default function Detail() { return <p>u</p> }\n`,
}
for (const [f, s] of Object.entries(files)) writeFileSync(dir + f, s)

const ds = (await checkAll(dir)).filter((d) => d.severity === 'error')
describe('typed routes in qatjs check', () => {
  it('writes routes.d.ts next to routes.js', () => {
    expect(readFileSync(dir + 'routes.d.ts', 'utf8')).toContain('type RoutePath = `/` | `/users/${string}`')
  })
  it('reports exactly the bad link and the missing param', () => {
    // (what each error means, whichever compiler checks it: the missing param is TS2345 from TypeScript 6
    // and TS2741 from 7 — both say the property is missing, D233)
    expect(ds.map((d) => `${d.file}:${d.line}:${d.col}`)).toEqual(['pages/home.qx:8:8', 'pages/home.qx:9:30'])
    // (said plainly, not as TypeScript says it — the whole route table, three times over)
    expect(ds[0]).toMatchObject({ code: 'TS2322', message: '"/userz/7" is not a route of this app. The nearest is /users/:param. (routes.d.ts lists them; an external link starts with its scheme: https://…)' })
    expect(['TS2345', 'TS2741']).toContain(ds[1].code)
    expect(ds[1].message).toMatch(/Property 'id' is missing in type '\{\}'/)
  })
})
