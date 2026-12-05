// `qatjs init && qatjs dev` with no config (Phase 4 DoD): the generated app is served, compiles, runs in
// a browser and hot-swaps; `qatjs compress` builds it; --shell / --remote add qat.federate.js.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { afterAll, describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'
import { dev } from '../src/dev.js'
import { preview } from '../src/preview.js'

const bin = join(process.cwd(), 'packages/toolchain/bin/qatjs.js')
const at = (name: string) => join(process.cwd(), 'packages/toolchain/test/.out', name)
const qat = (...args: string[]) => execFileSync(process.execPath, [bin, ...args], { encoding: 'utf8' })
// (an app depends on the toolchain's own version: every Qat package is released with one version)
const range = '^' + JSON.parse(readFileSync(join(process.cwd(), 'packages/toolchain/package.json'), 'utf8')).version

describe('qatjs init', () => {
  const dir = at('init-app')
  rmSync(dir, { recursive: true, force: true })
  qat('init', dir)
  let server: Awaited<ReturnType<typeof dev>> | undefined
  afterAll(() => server?.close())

  it('writes an app with no config file', () => {
    for (const f of ['package.json', 'index.html', 'src/main.js', 'src/routes.js', 'src/pages/home.qx', 'src/pages/404.qx', 'src/global.css', '.gitignore']) expect(existsSync(join(dir, f)), f).toBe(true)
    for (const f of ['vite.config.js', 'qat.config.js', 'tsconfig.json', 'qat.federate.js']) expect(existsSync(join(dir, f)), f).toBe(false)
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    // (D46: you import @qatjs/core and @qatjs/*; and what the macros compile to, `load` and `form`, 14 D Q3)
    expect(pkg.dependencies).toEqual({ '@qatjs/core': range, '@qatjs/router': range, '@qatjs/load': range, '@qatjs/form': range })
    expect(Object.keys(pkg.dependencies).every((n) => n.startsWith('@qatjs/'))).toBe(true) // (no name this project does not own)
    // (and TypeScript 7 for `qatjs check`: the native checker — without a TypeScript of the project's own, the check ran on the 6.x the toolchain brings for editors, three times slower, D361)
    expect(pkg.devDependencies).toEqual({ '@qatjs/toolchain': range, typescript: '7.0.2' })
    expect(pkg.scripts).toEqual({ dev: 'qatjs dev', build: 'qatjs compress', preview: 'qatjs preview', check: 'qatjs check' })
    // (as the templates have it: a width is the box's, padding and border included)
    expect(readFileSync(join(dir, 'src/global.css'), 'utf8')).toContain('box-sizing: border-box')
  })

  it('writes AGENTS.md (the dictionary, the reserved names, the rules, qatjs check --json) and a CLAUDE.md that includes it', async () => {
    const { RESERVED } = await import('@qatjs/compiler')
    const agents = readFileSync(join(dir, 'AGENTS.md'), 'utf8')
    expect(agents).toContain('| `useState` | `state` (`setX(v)` → `x = v`) |')
    expect(agents).toContain('`' + RESERVED.join(' ') + '`')
    expect(agents).toContain('qatjs check --json')
    expect(agents).toContain('The closure rule')
    expect(readFileSync(join(dir, 'CLAUDE.md'), 'utf8')).toBe('# CLAUDE.md\n\n@AGENTS.md\n')
    // --agents: the two files again, in a project that is not empty
    rmSync(join(dir, 'AGENTS.md'))
    qat('init', dir, '--agents')
    expect(readFileSync(join(dir, 'AGENTS.md'), 'utf8')).toBe(agents)
  })

  it('refuses a directory that is not empty', () => {
    expect(() => qat('init', dir)).toThrow(/is not empty/)
  })

  it('qatjs dev serves it; it runs in a browser and hot-swaps a page edit', async () => {
    server = await dev({ root: dir, port: 0, log: null })
    const browser = await chromium.launch({ channel: 'chrome' })
    try {
      const page = await browser.newPage()
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(server.url + '/')
      await page.locator('button').click()
      await page.locator('button').click()
      expect(await page.locator('button').textContent()).toBe('Clicked 2 times')
      await page.goto(server.url + '/nope')
      expect(await page.locator('h1').textContent()).toBe('Not found')
      await page.goto(server.url + '/')
      await page.locator('button').click()
      await page.waitForLoadState('networkidle')
      const file = join(dir, 'src/pages/home.qx')
      const t = Date.now()
      writeFileSync(file, readFileSync(file, 'utf8').replace('Clicked {count}', 'Pressed {count}'))
      await page.waitForFunction((t) => (globalThis as any).__qat_hmr?.sent >= t, t)
      expect(await page.locator('button').textContent()).toBe('Pressed 1 time')
      expect(errors).toEqual([])
    } finally {
      await browser.close()
    }
  }, 30_000)

  it('qatjs compress builds it', async () => {
    const r = await compress({ root: dir, log: null })
    expect(r.chunks.some((c) => c.route === 'src/pages/home.qx')).toBe(true)
    expect(r.initial).toBeLessThan(8000)
  })

  it('--shell and --remote add qat.federate.js (and @qatjs/federate)', () => {
    for (const [name, flag] of [['init-shell', ['--shell']], ['init-remote', ['--remote', 'payments']]] as const) {
      rmSync(at(name), { recursive: true, force: true })
      qat('init', at(name), ...flag)
      expect(readFileSync(join(at(name), 'qat.federate.js'), 'utf8')).toContain(flag[0] === '--shell' ? 'remotes: {' : "name: \"payments\",\n  exposes: { './routes': './src/remote-routes.js' }")
      expect(JSON.parse(readFileSync(join(at(name), 'package.json'), 'utf8')).dependencies['@qatjs/federate']).toBe(range)
    }
  })

  it('a shell with no remotes yet builds a page that boots: the import map of its shared packages comes from the inline boot', async () => {
    const shell = at('init-shell')
    await compress({ root: shell, log: null })
    const html = readFileSync(join(shell, 'dist/index.html'), 'utf8')
    expect(html).toContain('__qatFederate.federate(')
    expect(html).not.toMatch(/<script type="module" src=/) // (the boot imports the entry once the map is in)
    expect(html).not.toContain('modulepreload')
    const server = await preview({ root: shell, port: 0, log: null })
    const browser = await chromium.launch({ channel: 'chrome' })
    try {
      const page = await browser.newPage()
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(server.url + '/')
      expect(await page.locator('h1').textContent()).toBe('init-shell')
      expect(errors).toEqual([])
    } finally {
      await browser.close()
      await server.close()
    }
  }, 30_000)
})
