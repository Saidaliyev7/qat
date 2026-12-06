// `qatjs init --template admin | shop | docs` (9c A2, D252): each template is a whole app. From
// `qatjs init` to its first page in a browser under a minute; `qatjs check` finds nothing; its messages
// are complete in English and in Azerbaijani (D378; Azerbaijani was every value TODO, D252); the brand is a
// placeholder; its qat/ui components are copied in (src/ui), not imported from the package; it has
// CI and a README; `qatjs compress` builds it.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { chromium } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'
import { dev } from '../src/dev.js'
import { TEMPLATES } from '../src/init.js'

const repo = process.cwd()
const bin = join(repo, 'packages/toolchain/bin/qatjs.js')
const qat = (cwd: string, ...args: string[]) => execFileSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8' })

/** the app's dependencies, linked to the workspace's packages (npm install, offline) */
function link(dir: string) {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const docs = createRequire(join(repo, 'examples/docs/package.json'))
  for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
    const to = join(dir, 'node_modules', name)
    mkdirSync(dirname(to), { recursive: true })
    // (TypeScript 7, as the templates name it: the language package's own copy for its tests)
    const from = name === 'typescript' ? realpathSync(join(repo, 'packages/language/node_modules/typescript-7')) : name === '@qatjs/core' ? join(repo, 'packages/qat') : name.startsWith('@qatjs/') ? join(repo, 'packages', name.slice('@qatjs/'.length)) : dirname(docs.resolve(`${name}/package.json`))
    symlinkSync(from, to, 'dir')
  }
}

/** the first page of each template, and what it shows */
const FIRST: Record<string, { path: string; heading: string }> = {
  admin: { path: '/orders', heading: 'Orders' },
  shop: { path: '/', heading: 'Good things for every day' },
  docs: { path: '/', heading: 'My Docs' },
}

describe.each(Object.keys(TEMPLATES))('qatjs init --template %s', (template) => {
  const out = join(repo, 'packages/toolchain/test/.out/templates')
  const name = `my-${template}`
  const dir = join(out, name)
  let started = 0

  it('writes the app: README, CI, AGENTS.md, locales, its qat/ui components copied in, the brand a placeholder', () => {
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(out, { recursive: true })
    started = performance.now()
    qat(out, 'init', name, '--template', template)
    link(dir)
    for (const f of ['README.md', '.github/workflows/ci.yml', 'AGENTS.md', 'CLAUDE.md', '.gitignore', 'locales/en.json', 'locales/az.json', 'index.html', 'public/favicon.svg', 'src/routes.js'])
      expect(existsSync(join(dir, f)), f).toBe(true)
    for (const c of TEMPLATES[template]) expect(existsSync(join(dir, 'src/ui', c)), `src/ui/${c}`).toBe(true)
    // (the app's name in place of the placeholders; Qat's mark is not the app's)
    const files = ['index.html', 'README.md', 'package.json', 'locales/en.json'].map((f) => readFileSync(join(dir, f), 'utf8')).join('\n')
    expect(files).not.toMatch(/__APP_NAME__|__app_name__|__QAT_RANGE__/)
    expect(files).toContain(`My ${template[0].toUpperCase()}${template.slice(1)}`)
    expect(readFileSync(join(dir, 'public/favicon.svg'), 'utf8')).not.toBe(readFileSync(join(repo, 'packages/toolchain/templates/favicon.svg'), 'utf8'))
    expect(files).not.toMatch(/Kassa|Qat Shop/)
    // (components by copy: no source imports @qatjs/ui's components)
    const routes = readFileSync(join(dir, 'src/routes.js'), 'utf8')
    expect(routes).not.toContain('@qatjs/ui/components')
  })

  it('qatjs check: nothing to report — the app starts clean, in both its languages (D378; each az value was TODO, D252, and the first check 43 warnings)', () => {
    const r = JSON.parse(qat(dir, 'check', '.', '--json'))
    expect(r.diagnostics.map((d: any) => `${d.file}:${d.line} ${d.code} ${d.message}`)).toEqual([])
  }, 120_000)

  it('the messages: every key in English and in Azerbaijani, none left to write, the same placeholders in both, nothing for extract to add', () => {
    expect(qat(dir, 'i18n', 'extract', '.')).toContain('every locale has them')
    const en = JSON.parse(readFileSync(join(dir, 'locales/en.json'), 'utf8'))
    const az = JSON.parse(readFileSync(join(dir, 'locales/az.json'), 'utf8'))
    expect(Object.keys(az).sort()).toEqual(Object.keys(en).sort())
    expect(Object.values({ ...az, ...en }).filter((v) => v === 'TODO')).toEqual([])
    // (a translation takes the parameters its English takes: {name}, {count, plural, …})
    const params = (m: string) => [...m.matchAll(/\{(\w+)/g)].map((x) => x[1]).filter((n) => n !== 'one' && n !== 'other').sort()
    for (const k of Object.keys(en)) expect([k, params(az[k])]).toEqual([k, params(en[k])])
  }, 120_000)

  it('qatjs dev: the first page in a browser, under a minute from qatjs init', async () => {
    const server = await dev({ root: dir, port: 0, log: null })
    const browser = await chromium.launch({ channel: 'chrome' })
    try {
      const page = await browser.newPage()
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(server.url + FIRST[template].path)
      await expect.poll(() => page.locator('h1').first().textContent(), { timeout: 30_000 }).toBe(FIRST[template].heading)
      const ms = performance.now() - started
      console.log(`template ${template}: qatjs init → first page in ${(ms / 1000).toFixed(1)} s`)
      expect(ms).toBeLessThan(60_000)
      expect(errors).toEqual([])
    } finally {
      await browser.close()
      await server.close()
    }
  }, 120_000)

  it('qatjs compress builds it', async () => {
    const r = await compress({ root: dir, log: null, ...(template === 'docs' ? { static: true } : {}) })
    expect(r).toBeTruthy()
    expect(existsSync(join(dir, template === 'docs' ? 'dist/writing/index.html' : 'dist/server/entry.mjs'))).toBe(true)
  }, 120_000)
})
