// The extension's side: the bridge carries the panel's calls into the inspected page as
// expressions (`chrome.devtools.inspectedWindow.eval`), the selected element as `$0`, and fetches
// the graph from the page's origin; the built extension holds the same agent and panel as the
// drawer, and is zipped locally (never published).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { extensionBridge } from '../src/bridge.js'

/** a stand-in for the inspected page: its agent, `$0`, and its origin */
function chrome(agent: any, selected: any) {
  const evaluated: string[] = []
  return {
    evaluated,
    devtools: {
      inspectedWindow: {
        eval(expr: string, cb: (r: any, e?: any) => void) {
          evaluated.push(expr)
          try {
            cb(new Function('globalThis', '$0', 'location', `return ${expr}`)({ __qat_devtools_agent: agent }, selected, { origin: 'http://localhost:5173' }))
          } catch (e: any) {
            cb(undefined, { isException: true, value: e.message })
          }
        },
      },
    },
  }
}

describe('the extension bridge', () => {
  const agent = { call: (m: string, ...a: any[]) => ({ m, a }) }

  it('calls the agent with JSON arguments', async () => {
    const c = chrome(agent, null)
    const b = extensionBridge(c)
    expect(await b.call('patch', 'src/stores/cart.js#cart.items', [{ id: '1' }])).toEqual({ m: 'patch', a: ['src/stores/cart.js#cart.items', [{ id: '1' }]] })
    expect(c.evaluated[0]).toBe('globalThis.__qat_devtools_agent.call("patch", ...["src/stores/cart.js#cart.items",[{"id":"1"}]])')
  })

  it('explains the Elements panel’s selection ($0), or a selector', async () => {
    const el = { tag: 'button' }
    const b = extensionBridge(chrome(agent, el))
    expect(await b.explain()).toEqual({ m: 'explain', a: [el] })
    expect(await b.explain('.send')).toEqual({ m: 'explain', a: ['.send'] })
  })

  it('a page without the agent: a readable error', async () => {
    const b = extensionBridge(chrome(undefined, null))
    await expect(b.call('status')).rejects.toThrow()
  })
})

describe('the built extension (pnpm build)', () => {
  const dist = join(import.meta.dirname, '../dist/extension')
  it.skipIf(!existsSync(dist))('manifest v3: the agent injected in the page’s world at document_start, the panel in DevTools', () => {
    const m = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'))
    expect(m).toMatchObject({ manifest_version: 3, devtools_page: 'devtools.html', content_scripts: [{ js: ['agent.js'], run_at: 'document_start', world: 'MAIN' }] })
    // (the same agent file as the drawer's source)
    expect(readFileSync(join(dist, 'agent.js'), 'utf8')).toBe(readFileSync(join(import.meta.dirname, '../src/agent.js'), 'utf8'))
    expect(readFileSync(join(dist, 'panel.js'), 'utf8')).toMatch(/inspectedWindow/)
    // the local package: a zip whose entries are the folder's files
    const zip = readFileSync(join(dist, '../qat-devtools-extension.zip'))
    for (const f of ['manifest.json', 'agent.js', 'panel.js', 'panel.html', 'devtools.html', 'devtools.js']) expect(zip.includes(Buffer.from(f))).toBe(true)
  })
})
