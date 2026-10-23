// Typed routes through `qat check`: links to no route and wrong helper params are type errors.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkAll } from '../src'
import { typescriptMajor } from '../src/native'

const dir = process.cwd() + '/packages/language/test/.routes/'
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir + 'pages/users', { recursive: true })
const files: Record<string, string> = {
  'routes.js': `import { router, page } from '@qat/router'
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
describe('typed routes in qat check', () => {
  it('writes routes.d.ts next to routes.js', () => {
    expect(readFileSync(dir + 'routes.d.ts', 'utf8')).toContain('type RoutePath = `/` | `/users/${string}`')
  })
  it('reports exactly the bad link and the missing param', () => {
    // (the missing param: TypeScript 6 says TS2345, TypeScript 7 TS2741 — the project's own compiler)
    expect(ds.map((d) => `${d.file}:${d.line}:${d.col} ${d.code}`)).toEqual(['pages/home.qx:8:8 TS2322', `pages/home.qx:9:30 ${typescriptMajor(dir) === 7 ? 'TS2741' : 'TS2345'}`])
  })
})
