// Vue and Angular remotes that qat builds (Phase 10 B3): their components' props and events, the
// build (an expose carries its component only; the runtime is built once, declared shared and
// singleton, with its gzip size), a shell's shared build leaving the framework runtime to the
// import map, the cost a shell reports, the shell's remote element types, the dev expose and its
// HMR footer, and `ssr: 'import'` refused for a bridged remote.
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { componentApi, compressFramework, devBridged, devExpose, devFooter, isBridged } from '../src/federation-bridged.js'
import { FRAMEWORK_RUNTIME, checkFederationEnv, readFederation, remoteFrameworks, writeRemoteTypes } from '../src/federation.js'

const repo = process.cwd()
const fed = (f = '') => join(repo, 'examples/federation', f)

describe('componentApi: an expose’s props and events from its component', () => {
  it('Angular: signal inputs, input.required, model (and its change event), @Input (a setter too), output, @Output — each typed when written', () => {
    const api = componentApi(
      `import { Component, EventEmitter, Input, Output, input, model, output } from '@angular/core'
@Component({ selector: 'x-y', template: '' })
export class X {
  rows = input<Order[]>([])
  picked = input('')
  id = input.required<number>()
  open = model(false)
  @Input() label: string = ''
  @Input() set tone(v: 'a' | 'b') {}
  select = output<Order>()
  @Output() closed = new EventEmitter<void>()
  other = 3
}`,
      'x.component.ts',
      'angular',
    )
    expect(api.props).toEqual([
      { name: 'rows', type: 'Order[]' },
      { name: 'picked', type: 'string' },
      { name: 'id', type: 'number', required: true },
      { name: 'open', type: 'boolean' },
      { name: 'label', type: 'string' },
      { name: 'tone', type: "'a' | 'b'" },
    ])
    expect(api.events).toEqual([
      { name: 'openChange', type: 'boolean' },
      { name: 'select', type: 'Order' },
      { name: 'closed', type: 'void' },
    ])
  })
  it('Vue: defineProps<{…}> and defineEmits<{…}>, or the options’ props and emits', () => {
    expect(componentApi(readFileSync(fed('vue-widgets/src/stars.vue'), 'utf8'), 'stars.vue', 'vue')).toEqual({
      props: [
        { name: 'value', type: 'number', required: true },
        { name: 'max', type: 'number' },
        { name: 'label', type: 'string' },
      ],
      events: [{ name: 'rate', type: 'number' }],
    })
    expect(componentApi(`export default defineComponent({ props: { value: { type: Number, default: 0 }, label: String }, emits: ['change', 'update:value'] })`, 'x.js', 'vue')).toEqual({
      props: [
        { name: 'value', type: 'number' },
        { name: 'label', type: 'string' },
      ],
      events: [
        { name: 'change', type: null },
        { name: 'update:value', type: null },
      ],
    })
  })
})

describe('compressFramework: a Vue remote qat builds', () => {
  it('the expose carries its component; Vue is built once into assets/shared/, declared shared, singleton, with its size; custom-elements.json typed', async () => {
    const cfg = await readFederation(fed('vue-widgets'))
    expect(isBridged(cfg)).toBe(true)
    const out = join(repo, 'packages/toolchain/test/.out/vue-widgets')
    const r: any = await compressFramework(fed('vue-widgets'), cfg, { outDir: out, log: null, t0: performance.now() })
    const m = JSON.parse(readFileSync(join(out, 'qat.json'), 'utf8'))
    expect(m.framework).toBe('vue')
    expect(m.exposes['./Stars']).toMatchObject({ props: ['value', 'max', 'label'], events: ['rate'] })
    expect(m.shared.vue).toMatchObject({ version: '3.5.44', singleton: true })
    expect(Object.keys(m.shared).sort()).toEqual(['@qatjs/bridge-vue', '@vue/reactivity', '@vue/runtime-core', '@vue/runtime-dom', '@vue/shared', 'vue'])
    for (const s of Object.values(m.shared) as any[]) for (const f of Object.values(s.imports) as string[]) expect(existsSync(join(out, f))).toBe(true)
    expect(r.runtime).toBeGreaterThan(40_000)
    // (the expose: the component, its scoped style; vue imported by name, the bridge by its key, D324)
    const expose = readFileSync(join(out, m.exposes['./Stars'].file), 'utf8')
    expect(expose.length).toBeLessThan(4000)
    expect(expose).toMatch(/from\s*["']vue["']/)
    expect(expose).toMatch(/from\s*["']#bridge-vue\/remote["']/)
    expect(m.keys).toMatchObject({ '#bridge-vue/remote': '@qatjs/bridge-vue/remote' })
    expect(Object.keys(m.shared['@qatjs/bridge-vue'].imports)).toEqual(['#bridge-vue/remote'])
    expect(expose).toContain('.stars button.on[data-v-')
    const el = r.elements.modules[0].declarations[0]
    expect(el).toMatchObject({ tagName: 'vuewidgets-stars', events: [{ name: 'rate', type: { text: 'CustomEvent<number>' } }] })
    expect(el.members.map((x: any) => `${x.name}: ${x.type?.text}`)).toEqual(['value: number', 'max: number', 'label: string'])
  }, 120_000)
  it('the framework runtime is never bundled into a shared module of a shell (the import map gives the remotes’ singleton)', () => {
    for (const id of ['vue', '@vue/runtime-dom', '@angular/core', '@angular/common/http', 'rxjs', 'rxjs/operators', 'tslib']) expect(FRAMEWORK_RUNTIME.test(id), id).toBe(true)
    for (const id of ['qat', '@qatjs/router', 'dayjs', 'vuex-thing', 'angular-x']) expect(FRAMEWORK_RUNTIME.test(id), id).toBe(false)
  })
})

/** serve a few remotes' files on a port the system picks */
async function serve(files: Record<string, unknown>) {
  const s = createServer((req, res) => {
    const f = files[req.url ?? '']
    if (f === undefined) return res.writeHead(404).end()
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(f))
  })
  await new Promise<void>((r) => s.listen(0, 'localhost', () => r()))
  return { url: `http://localhost:${(s.address() as any).port}`, close: () => s.close() }
}

describe('a shell and its bridged remotes', () => {
  it('remoteFrameworks: each framework’s runtime once (per package, the largest), the remotes sharing it; one built by its own tooling on its own row', async () => {
    const vue = (v: string, gzip: number) => ({ vue: { version: v, imports: { vue: 'a.js' }, singleton: true, gzip }, '@vue/shared': { version: v, imports: { '@vue/shared': 'b.js' }, singleton: true, gzip: 7000 } })
    const s = await serve({
      '/a/qat.json': { name: 'a', framework: 'vue', exposes: { './Stars': 'x.js' }, shared: vue('3.5.44', 30_000) },
      '/b/qat.json': { name: 'b', framework: 'vue', exposes: { './Picker': 'y.js' }, shared: vue('3.5.40', 29_000) },
      '/c/qat.json': { name: 'c', framework: 'angular', exposes: { './Rating': 'main.js' }, shared: {} },
      '/q/qat.json': { name: 'q', framework: 'qat', exposes: {}, shared: {} },
    })
    try {
      const r = await remoteFrameworks({ a: `${s.url}/a/qat.json`, b: `${s.url}/b/qat.json`, c: `${s.url}/c/qat.json`, q: `${s.url}/q/qat.json`, gone: `${s.url}/gone/qat.json` })
      expect(r.frameworks).toEqual([
        { framework: 'Angular (own copy each)', runtime: 0, remotes: ['c'], components: ['c/Rating'] },
        { framework: 'Vue', runtime: 37_000, remotes: ['a', 'b'], components: ['a/Stars', 'b/Picker'] },
      ])
      expect(r.missing).toEqual([`remote gone (${s.url}/gone/qat.json): 404`])
    } finally {
      s.close()
    }
  })
  it('remotes.d.ts: each remote’s elements from its custom-elements.json, typed (the remote’s own types as their outline); QX-FEDERATION-SSR for a bridged remote mounted with ssr: import', async () => {
    const cem = { modules: [{ declarations: [{ customElement: true, tagName: 'ngorders-table', members: [{ kind: 'field', name: 'rows', type: { text: 'Order[]' } }, { kind: 'field', name: 'picked', type: { text: 'string' } }, { kind: 'field', name: 'free' }], events: [{ name: 'select', type: { text: 'CustomEvent<Order>' } }] }] }] }
    const s = await serve({ '/ng/qat.json': { name: 'ngorders', framework: 'angular', exposes: { './Table': 't.js' }, shared: {} }, '/ng/custom-elements.json': cem })
    const root = join(repo, 'packages/toolchain/test/.out/remote-types')
    rmSync(root, { recursive: true, force: true })
    mkdirSync(join(root, 'src'), { recursive: true })
    writeFileSync(join(root, 'package.json'), '{ "name": "shell", "type": "module" }')
    writeFileSync(join(root, 'qat.federate.js'), `export default { name: 'shell', remotes: { ngorders: '${s.url}/ng/qat.json' } }\n`)
    writeFileSync(join(root, 'src/routes.js'), `import { router } from '@qatjs/router'\nimport { remote } from '@qatjs/federate'\nexport default router({ '/o/**': remote('ngorders', './routes', { ssr: 'import' }) })\n`)
    try {
      expect(await writeRemoteTypes(root)).toEqual({ read: ['ngorders'], missing: [] })
      expect(readFileSync(join(root, 'remotes.d.ts'), 'utf8')).toContain(`"ngorders-table": import('@qatjs/core').RemoteElement<{ "rows": any[]; "picked": string; "free": any }, { "select": any }>`)
      const d = await checkFederationEnv(root)
      expect(d.map((x) => `${x.code} ${x.severity}`)).toEqual(['QX-FEDERATION-SSR error'])
      expect(d[0].message).toContain("`ssr: 'import'` is Qat-only")
    } finally {
      s.close()
    }
  })
})

describe('qatjs dev on a bridged remote', () => {
  it('its manifest: the exposes are the dev wrappers (with the components’ props and events), its runtime shared from the dev server', async () => {
    const cfg = await readFederation(fed('vue-widgets'))
    const b = devBridged(fed('vue-widgets'), cfg)
    expect(b.exposes).toEqual({ './Stars': { file: '@qatjs/expose/Stars.js', props: ['value', 'max', 'label'], events: ['rate'] } })
    expect(b.shared('http://localhost:9', { vue: '/@modules/vue/dist/vue.runtime.esm-bundler.js', '@vue/shared': '/@modules/@vue/shared/dist/shared.esm-bundler.js', dayjs: '/@modules/dayjs/esm/index.js', 'vue/': '/@modules/vue/' })).toEqual({
      vue: { version: '3.5.44', imports: { vue: 'http://localhost:9/@modules/vue/dist/vue.runtime.esm-bundler.js' }, singleton: true },
      '@vue/shared': { version: '3.5.44', imports: { '@vue/shared': 'http://localhost:9/@modules/@vue/shared/dist/shared.esm-bundler.js' }, singleton: true },
    })
  })
  it('the expose mounts the newest component; the component module’s footer registers it and swaps the mounted instances to a newer one (HMR)', async () => {
    const cfg = { name: 'vw', framework: 'vue', exposes: { './Stars': './src/stars.vue' } }
    expect(devExpose(cfg, './Stars', '/src/stars.vue')).toContain(`import "/src/stars.vue"\nimport { adapter } from '@qatjs/bridge-vue/remote'\nconst b = globalThis.__qat_bridged["vw/Stars"]`)
    const footer = devFooter(cfg, './Stars', 'const stars_default = {}\nexport { stars_default as default }')!
    expect(footer).toContain('("vw/Stars", stars_default)')
    expect(devFooter(cfg, './Stars', 'export const x = 1')).toBe(null)
    // (run it: a first version registers, a second swaps every mounted instance)
    const g = globalThis as any
    delete g.__qat_bridged
    const run = (c: unknown) => new Function('c', footer.replace('stars_default)', 'c)'))(c)
    const first = { v: 1 }
    run(first)
    const swapped: number[] = []
    g.__qat_bridged['vw/Stars'].mounted.add({ swap: () => swapped.push(g.__qat_bridged['vw/Stars'].c.v) })
    run(first) // (the same component again: no swap)
    run({ v: 2 })
    expect(swapped).toEqual([2])
    delete g.__qat_bridged
  })
})
