// qat/ui's custom-elements.json (9b B2): the standard Custom Elements Manifest of the whole set —
// each exported component as the element `define('ui-<name>', Component)` makes of it, with its
// attributes and properties (its props), events (its emits) and slots — read the way `qat
// federate` reads a remote's (9a B5: the same componentInterface), so editors, Storybook and docs
// tools know the set. Generated; the drift test keeps it in step.
//
//   node packages/ui/scripts/elements.mjs           write it
//   node packages/ui/scripts/elements.mjs --check   exit 1 if what is on disk differs
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ui = join(import.meta.dirname, '..')
const root = join(ui, '../..')
const out = join(ui, 'custom-elements.json')
// (QatHref: qat's type for a link — a string, checked against the app's routes when it has typed routes)
const ATTRIBUTE = /^(string|number|boolean|QatHref|'[^']*'( \| '[^']*')*)( \| (undefined|null))*$/

const kebab = (s) => s.replace(/[A-Z]/g, (c, i) => (i ? '-' : '') + c.toLowerCase())

/** the manifest, as text */
export async function build() {
  const { compile } = await import(join(root, 'packages/compiler/dist/index.js'))
  const { componentInterface } = await import(join(root, 'packages/toolchain/src/lib.js'))
  const modules = []
  const dir = join(ui, 'components')
  for (const folder of readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('_')).map((d) => d.name).sort()) {
    for (const f of readdirSync(join(dir, folder)).filter((f) => f.endsWith('.qx')).sort()) {
      const path = `components/${folder}/${f}`
      const source = readFileSync(join(dir, folder, f), 'utf8')
      const r = compile(source, { filename: join(dir, folder, f) })
      const declarations = []
      const exports = []
      for (const c of r.meta.components.filter((c) => c.exported)) {
        const api = await componentInterface(source, c.name, c)
        const tag = `ui-${kebab(c.name)}`
        declarations.push({
          kind: 'class',
          name: c.name,
          tagName: tag,
          customElement: true,
          ...(api.description ? { description: api.description } : {}),
          superclass: { name: 'HTMLElement' },
          attributes: api.props.filter((p) => !p.type || ATTRIBUTE.test(p.type)).map((p) => ({ name: kebab(p.name), fieldName: p.name, ...(p.description ? { description: p.description } : {}), ...(p.type ? { type: { text: p.type } } : {}), ...(p.default ? { default: p.default } : {}) })),
          members: api.props.map((p) => ({ kind: 'field', name: p.name, ...(p.description ? { description: p.description } : {}), ...(p.type ? { type: { text: p.type } } : {}), ...(p.default ? { default: p.default } : {}) })),
          events: api.events.map((e) => ({ name: e.name, type: { text: `CustomEvent<${e.detail}>` } })),
          ...(api.slots.length ? { slots: api.slots.map((x) => ({ name: x.name, ...(x.description ? { description: x.description } : {}) })) } : {}),
        })
        exports.push({ kind: 'js', name: c.exported, declaration: { name: c.name, module: path } }, { kind: 'custom-element-definition', name: tag, declaration: { name: c.name, module: path } })
      }
      if (declarations.length) modules.push({ kind: 'javascript-module', path, declarations, exports })
    }
  }
  return JSON.stringify({ $schema: 'https://raw.githubusercontent.com/webcomponents/custom-elements-manifest/main/schema.json', schemaVersion: '2.1.0', readme: '', modules }, null, 2) + '\n'
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = await build()
  if (process.argv.includes('--check')) {
    if (!existsSync(out) || readFileSync(out, 'utf8') !== text) {
      console.error('elements.mjs --check: out of date, run node packages/ui/scripts/elements.mjs')
      process.exit(1)
    }
    console.log('qat/ui custom-elements.json: in step with the components')
  } else {
    writeFileSync(out, text)
    console.log(`qat/ui custom-elements.json: ${JSON.parse(text).modules.reduce((n, m) => n + m.declarations.length, 0)} elements`)
  }
}
