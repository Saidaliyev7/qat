// 10b B5, D290: `mode: 'auto'` — the build picks a route's render mode from the render-mode checks,
// never one they fail: a guard → client, a browser API reached (from any route) → client, else
// server (static under the static adapter); a written mode is kept. The pick replaces the literal in
// the route table, and report.json and --analyze carry it with its reason.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compileRoutes } from '@qatjs/compiler'
import { autoModes, hasAuto } from '../src/auto-mode.js'
import { add } from '../src/add.js'
import { compress } from '../src/compress.js'

const repo = join(import.meta.dirname, '../../..')
const out = join(import.meta.dirname, '.out/auto-mode')
const app = (name: string, files: Record<string, string>) => {
  const root = join(out, name)
  rmSync(root, { recursive: true, force: true })
  for (const [f, text] of Object.entries({ 'package.json': JSON.stringify({ name, private: true, type: 'module' }), ...files })) {
    mkdirSync(dirname(join(root, f)), { recursive: true })
    writeFileSync(join(root, f), text)
  }
  return root
}
const pure = (name: string) => `export default function ${name}() {\n  return <p>${name}</p>\n}\n`

describe("mode: 'auto'", () => {
  const files = {
    'src/routes.js': `import { guard, page, router } from '@qatjs/router'
import { allowed } from './auth.js'
export default router({
  '/': page('./pages/home.qx', { mode: 'auto' }),
  '/about': page('./pages/about.qx', { mode: 'auto' }),
  '/size': page('./pages/size.qx', { mode: 'auto' }),
  '/wide': page('./pages/wide.qx', { mode: 'auto' }),
  '/admin': guard(() => allowed(), page('./pages/admin.qx', { mode: 'auto' }), { redirect: '/' }),
  '/pinned': page('./pages/about.qx', { mode: 'client' }),
})
`,
    'src/auth.js': 'export const allowed = () => true\n',
    // (a browser API at module scope, in a file two pages import: both fail, not only the first)
    'src/viewport.js': 'export const width = window.innerWidth\n',
    'src/pages/home.qx': pure('Home'),
    'src/pages/about.qx': pure('About'),
    'src/pages/admin.qx': pure('Admin'),
    'src/pages/size.qx': `import { width } from '../viewport.js'\nexport default function Size() {\n  return <p>{width}</p>\n}\n`,
    'src/pages/wide.qx': `import { width } from '../viewport.js'\nexport default function Wide() {\n  return <p>{width > 900 ? 'wide' : 'narrow'}</p>\n}\n`,
  }

  it('picks per route, from the checks: guard → client, a browser API reached → client (every route reaching it), else server; a written mode is not asked', () => {
    const root = app('picks', files)
    const { modes, decisions } = autoModes(root, join(root, 'src/routes.js'))
    expect(modes).toEqual({ '/': 'server', '/about': 'server', '/size': 'client', '/wide': 'client', '/admin': 'client' })
    expect(decisions.find((d) => d.target === '/size → client')?.reason).toContain('QX-SERVER-DOM')
    expect(decisions.find((d) => d.target === '/wide → client')?.reason).toContain('QX-SERVER-DOM')
    expect(decisions.find((d) => d.target === '/admin → client')?.reason).toContain('guard')
    for (const d of decisions) expect(d).toMatchObject({ by: 'graph', kind: 'mode', applied: true })
  })

  it("under the static adapter, server is static", () => {
    const root = app('static', { ...files, 'package.json': JSON.stringify({ name: 'static', private: true, type: 'module', qat: { adapter: 'static' } }) })
    expect(autoModes(root, join(root, 'src/routes.js')).modes).toMatchObject({ '/': 'static', '/about': 'static', '/size': 'client' })
  })

  it('the pick replaces the literal: the compiled table names the mode, never auto', () => {
    const src = files['src/routes.js']
    expect(hasAuto(src)).toBe(true)
    expect(hasAuto(src.replaceAll("'auto'", "'server'"))).toBe(false)
    const { code } = compileRoutes(src, { filename: 'src/routes.js', autoModes: { '/': 'server', '/about': 'server' } })
    expect(code).not.toMatch(/['"]auto['"]/)
    expect(code).toMatch(/about\.qx'\), \{ mode: ['"]server['"] \}/)
    // (a route the build did not decide: client, never auto)
    expect(code).toMatch(/size\.qx'\), \{ mode: ['"]client['"] \}/)
  })

  it('the admin, its routes auto: the same modes as written by hand; report.json and --analyze carry the decisions', async () => {
    const admin = join(out, 'admin')
    rmSync(admin, { recursive: true, force: true })
    cpSync(join(repo, 'examples/admin'), admin, { recursive: true, filter: (s) => !/[\\/](dist|dist-[^\\/]*|build|node_modules|test-results|playwright-report|\.out|\.qat[^\\/]*|e2e)$/.test(s) })
    // (links made absolute: as written, `../../../../packages/x` points nowhere from the copy, and
    // compress now stops on an import nothing resolves — the build had left them bare, 14 D)
    cpSync(join(repo, 'examples/admin/node_modules'), join(admin, 'node_modules'), { recursive: true, verbatimSymlinks: false, filter: (s) => !/[\\/]\.qat$/.test(s) })
    // (its qat/ui copies, as its `ui` script makes them: src/ui is not in git, and CI's clone has none — 14)
    const names = JSON.parse(readFileSync(join(admin, 'package.json'), 'utf8')).scripts.ui.split(' ').filter((w: string) => /^[a-z]+$/.test(w) && w !== 'qatjs' && w !== 'add')
    await add(admin, names, { surface: 'qx', force: true, log: () => {} })
    const routes = join(admin, 'src/routes.js')
    writeFileSync(routes, readFileSync(routes, 'utf8').replaceAll("mode: 'server'", "mode: 'auto'"))
    const logged: string[] = []
    await compress({ root: admin, cache: false, analyze: true, log: (s: string) => logged.push(s) })
    const report = JSON.parse(readFileSync(join(admin, 'dist/report.json'), 'utf8'))
    expect(report.decisions.filter((d: any) => d.kind === 'mode').map((d: any) => d.target).sort()).toEqual(['* → server', '/ → server', '/orders → server'])
    expect(logged.join('\n')).toContain('applied  graph   mode         /orders → server')
    // (rendered on the server, as by hand: the server build has the routes)
    expect(readdirSync(join(admin, 'dist/server'))).toContain('entry.mjs')
    for (const f of readdirSync(join(admin, 'dist/assets')).filter((f) => f.endsWith('.js'))) expect(readFileSync(join(admin, 'dist/assets', f), 'utf8')).not.toMatch(/mode:\s*['"]auto['"]/)
  }, 120_000)
})
