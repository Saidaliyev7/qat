// Components of other frameworks (Phase 10 B1): a binding from a source the toolchain names as a
// framework's (`bridges`), used as a JSX tag, is wrapped where it is imported; anything else from
// the same source, and every other import, is left as it is. QX-BRIDGE-ISLAND names the cost.
import { describe, expect, it } from 'vitest'
import { compile } from '../../src/index'

const run = (src: string, bridges: Record<string, 'vue' | 'angular' | 'react' | 'react17'>, filename = 'src/a.qx') => compile(src, { filename, bridges })

describe('bridged imports', () => {
  it('a Vue component (default, named, aliased): wrapped by vue(); a helper of the same package left alone', () => {
    const r = run(`import Picker, { VueDatePicker as DP, version } from '@vuepic/vue-datepicker'\nexport default function A() {\n  return <div><Picker /><DP placeholder="x" />{version}</div>\n}`, { '@vuepic/vue-datepicker': 'vue' })
    expect(r.code).toContain(`import { vue } from '@qatjs/bridge-vue/island'`)
    expect(r.code).toContain(`import _b$Picker, { VueDatePicker as _b$DP, version } from '@vuepic/vue-datepicker'`)
    expect(r.code).toContain(`const Picker = /*#__PURE__*/ vue(_b$Picker)`)
    expect(r.code).toContain(`const DP = /*#__PURE__*/ vue(_b$DP)`)
    expect(r.code).toContain('component(DP, { placeholder: ')
  })
  it('an Angular component: angular(); a React one: island() with React passed in', () => {
    const r = run(`import { OrdersTable } from './orders-table.component.ts'\nimport { Chart } from 'react-charts'\nexport default function A() {\n  return <div><OrdersTable rows={[]} /><Chart /></div>\n}`, { './orders-table.component.ts': 'angular', 'react-charts': 'react' })
    expect(r.code).toContain(`import { angular } from '@qatjs/bridge-angular/island'`)
    expect(r.code).toContain(`const OrdersTable = /*#__PURE__*/ angular(_b$OrdersTable)`)
    expect(r.code).toContain(`import { island } from '@qatjs/bridge-react/island'`)
    expect(r.code).toContain(`const Chart = /*#__PURE__*/ island(_b$Chart, { createElement: createElement, createRoot: createRoot })`)
    expect(r.code).toContain(`import { createElement } from 'react'`)
    expect(r.code).toContain(`import { createRoot } from 'react-dom/client'`)
  })
  it('React 16 or 17 (no react-dom/client): island() with render and unmountComponentAtNode (14 D, HospitalRun)', () => {
    const r = run(`import { Button } from '@hospitalrun/components'\nexport default function A() {\n  return <Button />\n}`, { '@hospitalrun/components': 'react17' }, 'src/a.tsx')
    expect(r.code).toContain(`const Button = /*#__PURE__*/ island(_b$Button, { createElement: createElement, render: render, unmountComponentAtNode: unmountComponentAtNode })`)
    expect(r.code).toMatch(/import \{ render, unmountComponentAtNode \} from 'react-dom'|import \{ unmountComponentAtNode, render \} from 'react-dom'/)
    expect(r.code).not.toContain('react-dom/client')
  })
  it('QX-BRIDGE-ISLAND (info) on each wrapped binding, with its framework and cost', () => {
    const r = run(`import { VueDatePicker } from '@vuepic/vue-datepicker'\nexport default function A() {\n  return <VueDatePicker />\n}`, { '@vuepic/vue-datepicker': 'vue' })
    expect(r.diagnostics.map((d) => [d.code, d.severity, d.line])).toEqual([['QX-BRIDGE-ISLAND', 'info', 1]])
    expect(r.diagnostics[0].message).toBe('`VueDatePicker` is a component of Vue: it renders as an island, with Vue on the page (≈ 32 kB)')
  })
  it('not used as a tag, not named in bridges, or a type import: nothing changes', () => {
    const src = `import { VueDatePicker } from '@vuepic/vue-datepicker'\nimport type { Order } from './orders-table.component.ts'\nexport default function A(p: { o: Order }) {\n  return <p>{String(VueDatePicker)}</p>\n}`
    const r = run(src, { '@vuepic/vue-datepicker': 'vue', './orders-table.component.ts': 'angular' })
    expect(r.code).not.toContain('bridge')
    expect(r.diagnostics).toEqual([])
    expect(run(src, {}).code).toBe(compile(src, { filename: 'src/a.qx' }).code)
  })
  it('in .tsx too', () => {
    const r = run(`import { VueDatePicker } from '@vuepic/vue-datepicker'\nexport default function A() {\n  return <VueDatePicker />\n}`, { '@vuepic/vue-datepicker': 'vue' }, 'src/a.tsx')
    expect(r.code).toContain('const VueDatePicker = /*#__PURE__*/ vue(_b$VueDatePicker)')
  })
})
