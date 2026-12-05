// An app with its own node_modules below the toolchain's (a monorepo's apps/ssr, installed apart
// from the root): its pages import the app's copy of @qatjs/core, and @qatjs/server and
// @qatjs/resume — the toolchain's own — imported the toolchain's. Two cores in one bundle: the
// server set the string renderer on one and the pages rendered with the other, still on the DOM
// (GET / answered 500, "document is not defined"); in the browser, @qatjs/resume resumed with a
// core the pages do not use. Every @qatjs/* import now resolves as the app resolves it (D373), and
// a build that still holds two copies of one stops (QX-COMPRESS-DUPLICATE).
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'
import { checkInstall, duplicatePackages } from '../src/singletons.js'

const base = join(process.cwd(), 'packages/toolchain/test/.out/mono-ssr')
const PACKAGES: Record<string, string> = { '@qatjs/core': 'qat', '@qatjs/router': 'router', '@qatjs/load': 'load' }

/** a real copy of a workspace package (not a link: a link is the same files) in `root`'s node_modules */
function install(root: string, name: string, version?: string) {
  const from = join(process.cwd(), 'packages', PACKAGES[name])
  const to = join(root, 'node_modules', name)
  mkdirSync(to, { recursive: true })
  cpSync(join(from, 'dist'), join(to, 'dist'), { recursive: true })
  const pkg = JSON.parse(readFileSync(join(from, 'package.json'), 'utf8'))
  writeFileSync(join(to, 'package.json'), JSON.stringify({ ...pkg, ...(version ? { version } : {}) }))
}

function app(name: string, own: string[], files: Record<string, string> = {}) {
  const root = join(base, name, 'apps/ssr')
  rmSync(join(base, name), { recursive: true, force: true })
  const src: Record<string, string> = {
    'package.json': JSON.stringify({ name: 'mono-ssr', private: true, type: 'module', dependencies: { '@qatjs/core': '*', '@qatjs/router': '*' } }),
    'index.html': '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>Mono</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>\n',
    'src/main.js': "import { render } from '@qatjs/core'\nimport routes from './routes.js'\nrender(routes, document.getElementById('app'))\n",
    'src/routes.js': "import { page, router } from '@qatjs/router'\nexport default router({\n  '/': page('./pages/home.qx', { mode: 'server' }),\n})\n",
    // (a block: dynamic() → range() → the renderer's fragment, where the DOM renderer threw)
    'src/pages/home.qx': 'export default function Home() {\n  let n = state(2)\n  return <main><h1>Mono</h1>{if (n > 1)}<p class="many">{n} items</p>{else}<p>one</p>{/if}<button on:click={() => n++}>more</button></main>\n}\n',
    ...files,
  }
  for (const [f, text] of Object.entries(src)) {
    mkdirSync(dirname(join(root, f)), { recursive: true })
    writeFileSync(join(root, f), text)
  }
  for (const p of own) install(root, p)
  return root
}
const get = async (root: string, path = '/') => {
  const { handler } = await import(pathToFileURL(join(root, 'dist/server/entry.mjs')).href + '?t=' + Math.random())
  const res: Response = await handler(new Request('http://localhost' + path))
  return { status: res.status, html: await res.text() }
}

afterAll(() => {
  if (!process.env.QAT_KEEP_OUT && existsSync(base)) rmSync(base, { recursive: true, force: true })
})

describe('an app with its own node_modules below the toolchain’s', () => {
  it('the same app with the toolchain’s install only: GET / is the page', async () => {
    const root = app('shared', [])
    await compress({ root, log: null, cache: false })
    const r = await get(root)
    expect(r.status).toBe(200)
    expect(r.html).toContain('<h1>Mono</h1>')
  }, 60_000)

  it('its own @qatjs/core and @qatjs/router: GET / is the page, rendered on the server', async () => {
    const root = app('own', ['@qatjs/core', '@qatjs/router'])
    await compress({ root, log: null, cache: false })
    const r = await get(root)
    expect(r.status).toBe(200)
    expect(r.html).toContain('<h1>Mono</h1>')
    expect(r.html).toMatch(/<p class="many"[^>]*>(<!--[^>]*-->)*2(<!--[^>]*-->)* items<\/p>/)
  }, 60_000)

  it('the browser’s build: @qatjs/resume, the toolchain’s, resumes with the app’s core — one core in dist/assets', async () => {
    const root = app('own-client', ['@qatjs/core', '@qatjs/router'])
    await compress({ root, log: null, cache: false, sourcemap: true })
    const sources = readdirSync(join(root, 'dist/assets')).filter((f) => f.endsWith('.map')).flatMap((f) => JSON.parse(readFileSync(join(root, 'dist/assets', f), 'utf8')).sources as string[])
    const cores = new Set(sources.filter((s) => /(qat|@qatjs\/core)\/dist\//.test(s)).map((s) => (/node_modules\/@qatjs\/core\//.test(s) ? 'the app’s' : 'the toolchain’s')))
    expect([...cores]).toEqual(['the app’s'])
  }, 60_000)
})

describe('QX-COMPRESS-DUPLICATE: two copies of a @qatjs/* package in one build', () => {
  it('duplicatePackages: a package by its directory, from the modules of a build', () => {
    const root = app('dup-unit', ['@qatjs/core'])
    const other = join(base, 'dup-unit')
    install(other, '@qatjs/core')
    const a = join(root, 'node_modules/@qatjs/core/dist/index.js')
    const b = join(other, 'node_modules/@qatjs/core/dist/index.js')
    expect(duplicatePackages([a, join(root, 'src/main.js'), join(root, 'node_modules/@qatjs/core/dist/element.js')])).toEqual([])
    const [d] = duplicatePackages([a, b, '\0virtual', join(root, 'src/main.js')])
    expect(d.name).toBe('@qatjs/core')
    expect(d.dirs).toHaveLength(2)
  })

  it('a package the app does not have, in two dependencies’ own node_modules: the build stops and names both', async () => {
    // (the app resolves no @qatjs/load of its own to give them: each library keeps its copy)
    const root = app('dup-build', ['@qatjs/core', '@qatjs/router'], {
      'src/main.js': "import { render } from '@qatjs/core'\nimport { a } from 'lib-a'\nimport { b } from 'lib-b'\nimport routes from './routes.js'\nconsole.log(a, b)\nrender(routes, document.getElementById('app'))\n",
    })
    for (const lib of ['lib-a', 'lib-b']) {
      const dir = join(root, 'node_modules', lib)
      mkdirSync(join(dir, 'node_modules/@qatjs/once'), { recursive: true })
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: lib, version: '1.0.0', type: 'module', main: 'index.js' }))
      writeFileSync(join(dir, 'index.js'), `import { once } from '@qatjs/once'\nexport const ${lib.slice(-1)} = once\n`)
      writeFileSync(join(dir, 'node_modules/@qatjs/once/package.json'), JSON.stringify({ name: '@qatjs/once', version: '1.0.0', type: 'module', main: 'index.js' }))
      writeFileSync(join(dir, 'node_modules/@qatjs/once/index.js'), `export const once = { of: ${JSON.stringify(lib)} }\n`)
    }
    const err = await compress({ root, log: null, cache: false }).then(() => null, (e) => String(e.message))
    expect(err).toMatch(/QX-COMPRESS-DUPLICATE @qatjs\/once is in this build twice/)
    expect(err).toContain('node_modules/lib-a/node_modules/@qatjs/once')
    expect(err).toContain('node_modules/lib-b/node_modules/@qatjs/once')
  }, 60_000)
})

describe('qatjs check: the app’s @qatjs/* packages and the toolchain’s (QX-INSTALL-DUPLICATE)', () => {
  it('one install: nothing', () => {
    expect(checkInstall(app('check-shared', []))).toEqual([])
  })
  it('a second copy at the same version: one note for the install, whatever the number of packages', () => {
    const one = checkInstall(app('check-own', ['@qatjs/core']))
    expect(one.map((d) => [d.code, d.severity, d.file])).toEqual([['QX-INSTALL-DUPLICATE', 'info', 'package.json']])
    expect(one[0].message).toContain('@qatjs/core is installed more than once, at the same version: in node_modules and ')
    const two = checkInstall(app('check-own-2', ['@qatjs/core', '@qatjs/router']))
    expect(two.map((d) => d.severity)).toEqual(['info'])
    expect(two[0].message).toContain('2 @qatjs/* packages are installed more than once, at the same version (@qatjs/core, @qatjs/router)')
  })
  it('a second copy at another version: an error', () => {
    const root = app('check-skew', [])
    install(root, '@qatjs/core', '0.8.0')
    const [d] = checkInstall(root)
    expect([d.code, d.severity]).toEqual(['QX-INSTALL-DUPLICATE', 'error'])
    expect(d.message).toMatch(/at different versions: .*\(0\.8\.0\) and .*\(\d+\.\d+\.\d+/)
  })
})
