// qat/ui's pages: every folder of the set has one — its entry in src/data/components.js, its route,
// its live example — and every entry is a folder of the manifest (custom-elements.json).
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { uiPage } from '../plugins/docs.js'
import { COMPONENTS } from '../src/data/components.js'

const at = (f) => new URL('../' + f, import.meta.url)
const manifest = JSON.parse(readFileSync(new URL('../../../packages/ui/custom-elements.json', import.meta.url), 'utf8'))
const folders = manifest.modules.map((m) => m.path.split('/')[1])
const routes = readFileSync(at('src/routes.js'), 'utf8')

describe('qat/ui pages', () => {
  test('one page per folder of the manifest, none extra', () => {
    expect(COMPONENTS.map((c) => c.slug).sort()).toEqual([...new Set(folders)].sort())
  })

  test.each(COMPONENTS.map((c) => c.slug))('%s: a route, an example, the manifest’s props and events', (slug) => {
    expect(routes).toContain(`'/ui/${slug}': layout('./layouts/ui.qx', { '/': page('./ui-examples/${slug}.qx', { mode: 'static' }) }, { load: () => component('${slug}') })`)
    expect(existsSync(at(`src/ui-examples/${slug}.qx`))).toBe(true)
    const page = uiPage(slug)
    const mod = manifest.modules.find((m) => m.path === `components/${slug}/${slug}.qx`)
    expect(page.components.map((c) => c.name)).toEqual(mod.declarations.map((d) => d.name))
    expect(page.components.flatMap((c) => c.events.map((e) => e.name))).toEqual(mod.declarations.flatMap((d) => d.events.map((e) => e.name)))
    // (the example reads as it would after `qatjs add`: ./ui/)
    expect(page.source).toContain('./ui/')
    expect(page.source).not.toContain('../ui/')
  })
})
