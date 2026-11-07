// `qatjs check` runs QX-UI-FOCUS-REMOVED over the project's own stylesheets (9b B2): not
// node_modules, dist, dist-<name> (another build's output) or a dot-directory; the lint key `ui-focus-removed` turns it down or off.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkAll } from '../src'

const dir = join(process.cwd(), 'packages/language/test/.focus')
const files: Record<string, string> = {
  'package.json': '{ "name": "focus-fixture", "private": true }\n',
  'src/app.qx': 'export default function App() { return <p>hi</p> }\n',
  'src/app.css': '.ok:focus-visible { outline: none; box-shadow: var(--ring); }\n.bad { outline: none; }\n',
  'node_modules/x/x.css': '.a { outline: none }\n',
  'dist/x.css': '.a { outline: none }\n',
  // (another build's output: `--pwa` writes dist-pwa/ — 12 B4)
  'dist-pwa/assets/x.css': '.a { outline: none }\n',
  '.cache/x.css': '.a { outline: none }\n',
}
rmSync(dir, { recursive: true, force: true })
for (const [f, text] of Object.entries(files)) {
  mkdirSync(join(dir, f, '..'), { recursive: true })
  writeFileSync(join(dir, f), text)
}
const found = async (lint?: Record<string, 'off' | 'warn' | 'error'>) =>
  (await checkAll(dir, { lint })).filter((d) => d.code === 'QX-UI-FOCUS-REMOVED').map((d) => `${d.file}:${d.line}:${d.col} ${d.severity}`)

describe('qatjs check: QX-UI-FOCUS-REMOVED', () => {
  it('flags the project’s own sheet only, as an error', async () => {
    expect(await found()).toEqual(['src/app.css:2:1 error'])
  })
  it('lint ui-focus-removed: warn makes it a warning, off removes it', async () => {
    expect(await found({ 'ui-focus-removed': 'warn' })).toEqual(['src/app.css:2:1 warning'])
    expect(await found({ 'ui-focus-removed': 'off' })).toEqual([])
  })
})
