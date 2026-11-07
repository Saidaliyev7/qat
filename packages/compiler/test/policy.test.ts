// @qatjs/policy in the compiler (Phase 9a B3): an undeclared permission is QX-POLICY-UNKNOWN with the
// nearest declared name as the fix (components and plain modules); components and route guards
// carry the permissions they ask for in the program graph.
import { describe, expect, it } from 'vitest'
import { check, compile, compileRoutes, nearest } from '../src/index'

const POLICY = ['orders.place', 'orders.cancel', 'products.edit', 'reports.view']

describe('QX-POLICY-UNKNOWN', () => {
  it('a typo: the nearest declared name as the fix; a declared one passes; without policy.json nothing is checked', () => {
    const src = `import { can } from '@qatjs/policy'
export default function A() {
  return <p>{if (can('orders.cancle'))}x{/if}{if (can('orders.cancel'))}y{/if}{if (can("billing"))}z{/if}</p>
}`
    const d = compile(src, { filename: 'a.qx', policy: POLICY }).diagnostics.filter((x) => x.code === 'QX-POLICY-UNKNOWN')
    expect(d.map((x) => x.message)).toEqual([
      "The permission 'orders.cancle' is not declared in policy.json — did you mean 'orders.cancel'?",
      "The permission 'billing' is not declared in policy.json (declared: orders.place, orders.cancel, products.edit, reports.view)",
    ])
    expect(d[0].fix).toMatchObject({ message: "Use 'orders.cancel'", edits: [{ text: "'orders.cancel'" }] })
    expect(d[1].fix).toBeUndefined()
    expect(compile(src, { filename: 'a.qx' }).diagnostics.filter((x) => x.code === 'QX-POLICY-UNKNOWN')).toEqual([])
  })
  it("another module's can, or a can not imported from @qatjs/policy, is not checked", () => {
    const src = `import { can } from './mine'
export default function A() { return <p>{if (can('anything'))}x{/if}</p> }`
    expect(compile(src, { filename: 'a.qx', policy: POLICY }).diagnostics.filter((x) => x.code === 'QX-POLICY-UNKNOWN')).toEqual([])
  })
  it('a route table guard (a plain module) is checked by check()', () => {
    const d = check({}, { policy: POLICY, modules: { 'src/routes.js': `import { can } from '@qatjs/policy'\nimport { guard, page, router } from '@qatjs/router'\nexport default router({ '/r': guard(() => can('report.view'), page('./r.qx')) })\n` } })
    expect(d.map((x) => [x.code, x.file, x.message])).toEqual([['QX-POLICY-UNKNOWN', 'src/routes.js', "The permission 'report.view' is not declared in policy.json — did you mean 'reports.view'?"]])
  })
  it('nearest: a typo or a missing segment, not an unrelated name', () => {
    expect(nearest('orders.plcae', POLICY)).toBe('orders.place')
    expect(nearest('edit', POLICY)).toBe(null)
  })
})

describe('the graph: the permissions a component and a route ask for', () => {
  it('a component: the literal names of its can() calls', () => {
    const r = compile(`import { can } from '@qatjs/policy'
export default function Detail() {
  return <div>{if (can('products.edit'))}<button>edit</button>{/if}<button on:click={() => can('orders.cancel') && 1}>x</button></div>
}`, { filename: 'src/d.qx', program: true })
    expect(r.meta.program!.nodes.find((n) => n.kind === 'component')).toMatchObject({ permissions: ['products.edit', 'orders.cancel'] })
  })
  it("a route: its guards' (and loads') can() calls", () => {
    const r = compileRoutes(`import { can } from '@qatjs/policy'
import { guard, page, router } from '@qatjs/router'
export default router({
  '/': page('./home.qx'),
  '/reports': guard(() => can('reports.view'), page('./reports.qx')),
})`, { filename: 'src/routes.js', program: true })
    const routes = r.program!.nodes.filter((n) => n.kind === 'route')
    expect(routes.map((n) => [n.id, n.permissions])).toEqual([
      ['/', undefined],
      ['/reports', ['reports.view']],
    ])
  })
})
