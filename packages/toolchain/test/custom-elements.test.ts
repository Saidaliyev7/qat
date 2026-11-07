// @vitest-environment happy-dom
// custom-elements.json (Phase 9a B5): the Custom Elements Manifest from `qatjs compress --lib`
// (define()) and from `qatjs federate` (a React or Angular remote's exposes, as the elements its
// bridge defines), with props typed, events, and slots; each validated against the standard
// schema (custom-elements-manifest 2.1.0) and read by Storybook's web-components preset, which
// turns it into the docs' controls.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { compile } from '@qatjs/compiler'
import { compress } from '../src/compress.js'
import { readFederation } from '../src/federation.js'
import { federationElements } from '../src/lib.js'

const repo = join(import.meta.dirname, '../../..')
const lib = join(repo, 'examples/lib-elements')
const fed = join(repo, 'examples/federation')
const require = createRequire(join(repo, 'packages/schemas/package.json'))
const compiled = (f: string) => compile(readFileSync(f, 'utf8'), { filename: f })
const manifests: Record<string, any> = {}
const declaration = (m: any, tag: string) => m.modules.flatMap((x: any) => x.declarations).find((d: any) => d.tagName === tag)

beforeAll(async () => {
  manifests.lib = ((await compress({ root: lib, out: '.out/cem', lib: true, log: null })) as any).manifest
  for (const r of ['widgets', 'angular-widgets', 'payments']) manifests[r] = await federationElements(join(fed, r), await readFederation(join(fed, r)), compiled)
  // (a Vue remote qat builds: its elements typed from the component, B3)
  const { compressFramework } = await import('../src/federation-bridged.js')
  manifests['vue-widgets'] = ((await compressFramework(join(fed, 'vue-widgets'), await readFederation(join(fed, 'vue-widgets')), { outDir: join(repo, 'packages/toolchain/test/.out/cem-vue'), log: null, t0: 0 })) as any).elements
}, 120_000)

describe('custom-elements.json', () => {
  it('slots: children is the unnamed slot, slots.x each named one, described from the props type', () => {
    expect(declaration(manifests.lib, 'qat-panel').slots).toEqual([
      { name: '', description: 'the body' },
      { name: 'actions', description: 'buttons beside the heading' },
      { name: 'footer', description: 'a line under the body' },
    ])
    // (a component that renders no children has none)
    expect(declaration(manifests.lib, 'qat-counter').slots).toBeUndefined()
  })

  it('qatjs federate: a React remote’s expose is <remote-expose>, its props typed from the source; an Angular one, as declared', () => {
    const w = declaration(manifests.widgets, 'widgets-rating')
    expect(w).toMatchObject({ kind: 'class', name: 'WidgetsRating', customElement: true, superclass: { name: 'HTMLElement' } })
    expect(w.attributes).toEqual([
      { name: 'value', fieldName: 'value', type: { text: 'number' }, default: '0' },
      { name: 'max', fieldName: 'max', type: { text: 'number' }, default: '5' },
    ])
    expect(w.events).toEqual([{ name: 'rate', type: { text: 'CustomEvent<unknown>' } }])
    expect(manifests.widgets.modules.at(-1).exports).toEqual([{ kind: 'custom-element-definition', name: 'widgets-rating', declaration: { name: 'WidgetsRating', module: 'src/Rating.jsx' } }])
    const ng = declaration(manifests['angular-widgets'], 'ngwidgets-rating')
    expect(ng.members.map((m: any) => m.name)).toEqual(['value', 'max', 'label'])
    expect(ng.events.map((e: any) => e.name)).toEqual(['rate'])
    // a Qat remote with no define(): its exposes are modules a shell imports, not elements
    expect(manifests.payments.modules).toEqual([])
  })

  it('every manifest validates against the Custom Elements Manifest schema (2.1.0)', () => {
    const Ajv = require('ajv').default
    const schema = JSON.parse(readFileSync(join(repo, 'packages/toolchain/node_modules/custom-elements-manifest/schema.json'), 'utf8'))
    const validate = new Ajv({ strict: false, allErrors: true }).compile(schema)
    for (const [name, m] of Object.entries(manifests)) {
      const { $schema, ...doc } = m
      expect([name, $schema, validate(doc), validate.errors]).toEqual([name, 'https://unpkg.com/custom-elements-manifest@2.1.0/schema.json', true, null])
    }
  })

  it('Storybook’s web-components preset reads it: each element’s props, attributes, events and slots become argTypes', async () => {
    // (Lit's one-time "dev mode" notice, marked as issued: the test log stays clean)
    ;((globalThis as any).litIssuedWarnings ??= new Set()).add('dev-mode')
    const sb = await import(/* @vite-ignore */ join(lib, 'node_modules/@storybook/web-components/dist/index.js'))
    const { parameters } = await import(/* @vite-ignore */ join(lib, 'node_modules/@storybook/web-components/dist/entry-preview-argtypes.js'))
    sb.setCustomElementsManifest({ ...manifests.lib, modules: [...manifests.lib.modules, ...manifests.widgets.modules] })
    const panel = parameters.docs.extractArgTypes('qat-panel')
    // (the unnamed slot, name '' as the schema has it, is in the manifest; Storybook lists only named ones)
    expect(Object.fromEntries(Object.entries<any>(panel).map(([k, v]) => [k, v.table.category]))).toEqual({ title: 'attributes', actions: 'slots', footer: 'slots' })
    expect(panel.title).toMatchObject({ description: 'the heading', type: { name: 'string' }, table: { defaultValue: { summary: "''" } } })
    expect(parameters.docs.extractComponentDescription('qat-panel')).toBe('A titled panel: its body, actions beside the heading, and a footer line.')
    const counter = parameters.docs.extractArgTypes('qat-counter')
    expect(counter.change.table.category).toBe('events')
    expect(counter.onChange).toMatchObject({ action: { name: 'change' } })
    expect(parameters.docs.extractArgTypes('widgets-rating').max).toMatchObject({ type: { name: 'number' }, table: { category: 'attributes', defaultValue: { summary: '5' } } })
  })
})
