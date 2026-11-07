// Components of other frameworks inside a Qat app (Phase 10 B1). The toolchain says which import
// sources are a framework's (`options.bridges`: a package with a `vue`, `@angular/core` or `react`
// peer, a local Angular component); a binding from one of them that the file uses as a JSX tag is
// wrapped where it is imported —
//
//   import _b$DatePicker from '@vuepic/vue-datepicker'
//   const DatePicker = /*#__PURE__*/ vue(_b$DatePicker)
//
// — so every use is an ordinary Qat component call. QX-BRIDGE-ISLAND (info) names what it costs:
// the bridged subtree is an island with its framework's runtime.
import type { Node } from './ast'
import { collectSites } from './program'
import type { Ctx } from './context'

export type Framework = 'vue' | 'angular' | 'react' | 'react17'

/** each framework's bridge: the entry, the wrapper, what it needs passed in, and its runtime's cost (gzip, approximate) */
const BRIDGE: Record<Framework, { entry: string; fn: string; args?: [string, string][]; cost: string; name: string }> = {
  vue: { entry: '@qatjs/bridge-vue/island', fn: 'vue', cost: '≈ 32 kB', name: 'Vue' },
  // (measured, JIT: until the build links Angular ahead of time — Phase 10, after B2 and B3, D269)
  angular: { entry: '@qatjs/bridge-angular/island', fn: 'angular', cost: '≈ 98 kB measured, compiled ahead of time', name: 'Angular' },
  react: { entry: '@qatjs/bridge-react/island', fn: 'island', args: [['react', 'createElement'], ['react-dom/client', 'createRoot']], cost: '≈ 45 kB', name: 'React' },
  // (React 16 and 17: no react-dom/client; the island renders with `render`, 14 D HospitalRun)
  react17: { entry: '@qatjs/bridge-react/island', fn: 'island', args: [['react', 'createElement'], ['react-dom', 'render'], ['react-dom', 'unmountComponentAtNode']], cost: '≈ 45 kB', name: 'React' },
}

export function bridgeImports(ctx: Ctx) {
  const bridges = ctx.options.bridges
  if (!bridges) return
  const tags = new Set(collectSites(ctx).usages.map((u) => u.name))
  for (const s of ctx.program.body as Node[]) {
    if (s.type !== 'ImportDeclaration' || s.importKind === 'type') continue
    const fw = bridges[String(s.source.value)] as Framework | undefined
    if (!fw) continue
    const b = BRIDGE[fw]
    const wrapped = (s.specifiers as Node[]).filter((sp) => sp.type !== 'ImportNamespaceSpecifier' && sp.importKind !== 'type' && tags.has(sp.local.name))
    if (!wrapped.length) continue
    const fn = ctx.use(b.entry, b.fn)
    const extra = b.args ? `, { ${b.args.map(([entry, name]) => `${name}: ${ctx.use(entry, name)}`).join(', ')} }` : ''
    for (const sp of wrapped) {
      const local = sp.local.name
      const inner = `_b$${local}`
      // (an aliased or default specifier keeps its imported name; the local one is the wrapper)
      if (sp.type === 'ImportDefaultSpecifier') ctx.printer.replace(sp, inner)
      else ctx.printer.replace(sp, `${sp.imported.name ?? JSON.stringify(sp.imported.value)} as ${inner}`)
      // (in the header, above the import: an import is bound before the module's first statement runs)
      ctx.hoisted.push(`const ${local} = /*#__PURE__*/ ${fn}(${inner}${extra})`)
      ctx.error('QX-BRIDGE-ISLAND', sp.local, { name: local, framework: b.name, cost: b.cost })
    }
  }
}
