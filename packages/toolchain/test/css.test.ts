// Stylesheets (additions §5.3): `<style lang="scss">` through sass-embedded (optional, with a clear
// error when absent), `<style lang="postcss">` through the project's postcss.config, Tailwind v4
// `@apply` without `@reference`, scoping after preprocessing (B6), Lightning CSS in compress — and
// the same results in qatjs dev and qatjs compress.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { compile } from '@qatjs/compiler'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'
import { css, finish, preprocessStyle } from '../src/css.js'
import { dev } from '../src/dev.js'

const root = join(process.cwd(), 'packages/toolchain/test/.out/css-app')
const write = (file: string, text: string, at = root) => (mkdirSync(dirname(join(at, file)), { recursive: true }), writeFileSync(join(at, file), text))
/** a .qx file preprocessed and compiled as qatjs dev and compress do; its scoped CSS */
async function scoped(source: string, file = join(root, 'src/c.qx')) {
  const r = compile(await preprocessStyle(source, file, { root }), { filename: file, extractCss: true })
  expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
  return { css: r.css!.replace(/q-\w+/g, 'q-x'), code: r.code }
}
const flat = (s: string) => s.replace(/\s+/g, ' ').trim()

beforeAll(() => {
  rmSync(root, { recursive: true, force: true })
  write('package.json', JSON.stringify({ name: 'css-app', private: true, type: 'module', dependencies: { '@qatjs/core': '*' }, browserslist: ['safari 13'] }))
  write('postcss.config.js', `// a project plugin: px → rem for font sizes\nexport default { plugins: [{ postcssPlugin: 'rem', Declaration: { 'font-size': (d) => { d.value = d.value.replace(/(\\d+)px/, (_, n) => n / 16 + 'rem') } } }] }\n`)
  write('src/_mixins.scss', '@mixin card($pad) { padding: $pad; border-radius: 4px; }\n')
})

describe('<style lang="scss">', () => {
  it('variables, nesting, mixins and partials compile; scoping runs after (B6)', async () => {
    const { css } = await scoped(`export default function C() {\n  return <div class="card"><a class="link">x</a></div>\n}\n\n<style lang="scss">\n@use 'sass:color';\n@use 'mixins' as m;\n$c: #336;\n.card {\n  @include m.card(8px);\n  .link { color: $c; &:hover { color: color.adjust($c, $lightness: -10%); } }\n}\n</style>\n`)
    // (D22: the attribute goes on the last compound of each selector)
    expect(flat(css)).toBe(flat(`.card[q-x] { padding: 8px; border-radius: 4px; } .card .link[q-x] { color: #336; } .card .link[q-x]:hover { color: #222244; }`))
  })

  it("a package's stylesheet by its name, from node_modules (`@use '@angular/material' as mat`, 14 D)", async () => {
    write('node_modules/@acme/theme/_index.scss', '@mixin brand { color: #123456; }\n')
    const { css } = await scoped(`export default function C() {\n  return <p class="b">x</p>\n}\n\n<style lang="scss">\n@use '@acme/theme' as t;\n.b { @include t.brand; }\n</style>\n`)
    expect(flat(css)).toBe('.b[q-x] { color: #123456; }')
  })
  it("a stylesheet Sass rejects: its message and line, as the build's error (not a crash)", async () => {
    const file = join(root, 'src/bad.qx')
    await expect(preprocessStyle(`export default function C() {\n  return <p>x</p>\n}\n\n<style lang="scss">\n.a { color: red; }\n@use 'nowhere-at-all';\n</style>\n`, file, { root })).rejects.toThrow(/bad\.qx: .*(Can't find stylesheet to import|use rules must be written before).*\(line \d+\)/)
  })
  it('lang="sass" (indented syntax) too', async () => {
    const { css } = await scoped(`export default function C() {\n  return <p class="t">x</p>\n}\n\n<style lang="sass">\n.t\n  color: red\n</style>\n`)
    expect(flat(css)).toBe('.t[q-x] { color: red; }')
  })

  it('without sass-embedded installed: an error naming the package', async () => {
    const bare = join(tmpdir(), 'qat-css-no-sass')
    rmSync(bare, { recursive: true, force: true })
    write('package.json', '{"name":"bare","type":"module"}', bare)
    await expect(preprocessStyle('export default function C() { return <p /> }\n<style lang="scss">.a { b: c }</style>', join(bare, 'c.qx'), { root: bare })).rejects.toThrow(
      /<style lang="scss"> needs the optional dependency sass-embedded \(npm i -D sass-embedded\)/,
    )
    rmSync(bare, { recursive: true, force: true })
  })

  it('an unsupported lang is an error', async () => {
    await expect(preprocessStyle('<style lang="less">.a{}</style>', join(root, 'c.qx'), { root })).rejects.toThrow(/lang="less"> is not supported/)
  })
})

describe('<style lang="postcss">', () => {
  it('runs the project’s postcss.config plugins, then scopes', async () => {
    const { css } = await scoped(`export default function C() {\n  return <h1 class="big">x</h1>\n}\n\n<style lang="postcss">\n.big { font-size: 32px; }\n</style>\n`)
    expect(flat(css)).toBe('.big[q-x] { font-size: 2rem; }')
  })

  it('without a postcss.config: an error saying so', async () => {
    const bare = join(tmpdir(), 'qat-css-no-postcss')
    write('package.json', '{"name":"bare","type":"module"}', bare)
    await expect(css('.a{}', join(bare, 'c.qx'), { root: bare, lang: 'postcss' })).rejects.toThrow(/needs a postcss.config.js in the project/)
    rmSync(bare, { recursive: true, force: true })
  })
})

describe('@apply (Tailwind v4)', () => {
  it('expands utilities inside <style> with no @reference, then scopes', async () => {
    const { css } = await scoped(`export default function C() {\n  return <button class="btn">x</button>\n}\n\n<style>\n.btn { @apply px-4 font-bold; }\n.btn:hover { @apply underline; }\n</style>\n`)
    expect(css).not.toContain('@apply')
    expect(css).not.toContain('@reference')
    // (reference mode: theme values are inlined as var() fallbacks; no theme or preflight is emitted)
    expect(flat(css)).toContain('.btn[q-x] { padding-inline: calc(var(--spacing, 0.25rem) * 4); --tw-font-weight: var(--font-weight-bold, 700); font-weight: var(--font-weight-bold, 700); }')
    expect(css).not.toContain('/*! tailwindcss')
    expect(css).not.toContain('--color-red-500')
    expect(flat(css)).toContain('.btn[q-x]:hover { text-decoration-line: underline; }')
  })

  it('with scss: preprocessed first, then @apply, then scoped', async () => {
    const { css } = await scoped(`export default function C() {\n  return <nav class="nav"><a>x</a></nav>\n}\n\n<style lang="scss">\n.nav { a { @apply underline; } }\n</style>\n`)
    expect(flat(css)).toBe('.nav a[q-x] { text-decoration-line: underline; }')
  })
})

describe('Lightning CSS in compress', () => {
  it('minifies and prefixes for the project’s browserslist', async () => {
    const out = await finish('.a {\n  user-select: none;\n  color: red;\n}\n', root)
    expect(out).toBe('.a{-webkit-user-select:none;user-select:none;color:red}')
  })
})

describe('dev and compress agree', () => {
  const component = `export default function C() {\n  return <div class="card"><a class="link">x</a></div>\n}\n\n<style lang="scss">\n.card { .link { color: blue; } }\n</style>\n`
  let server: Awaited<ReturnType<typeof dev>>
  beforeAll(async () => {
    write('index.html', '<!doctype html><html><head></head><body><script type="module" src="/src/main.js"></script></body></html>')
    write('src/main.js', "import { render } from '@qatjs/core'\nimport C from './c.qx'\nrender(C, document.body)\n")
    write('src/c.qx', component)
    server = await dev({ root, port: 0, log: null })
  })
  afterAll(() => server?.close())

  it('qatjs dev serves the preprocessed, scoped CSS', async () => {
    const code = await (await fetch(server.url + '/src/c.qx')).text()
    expect(code).toMatch(/_hot\$css\.css\("q-\w+", "\.card \.link\[q-\w+\] \{\\n {2}color: blue;\\n\}"\)/)
  })

  it('qatjs compress extracts the same rule, minified', async () => {
    await compress({ root, log: null })
    const html = readFileSync(join(root, 'dist/index.html'), 'utf8')
    expect(html).toMatch(/<style nonce="__QAT_CSP_NONCE__">\.card \.link\[q-\w+\]\{color:#00f\}<\/style>/)
    expect(readdirSync(join(root, 'dist/assets')).some((f) => f.endsWith('.css'))).toBe(false) // the entry's CSS is inlined
  })

  it('a preprocessing error in dev is an overlay at the file', async () => {
    write('src/bad.qx', 'export default function B() {\n  return <p />\n}\n\n<style lang="scss">\n.a { color: $nope; }\n</style>\n')
    const code = await (await fetch(server.url + '/src/bad.qx')).text()
    const shown = JSON.parse(/overlay\((.*)\)\n/.exec(code)![1])
    expect(shown.diagnostics[0].code).toBe('QX-STYLE-PREPROCESS')
    expect(shown.diagnostics[0].message).toMatch(/Undefined variable/)
  })
})

describe('a package’s theme: its CSS imported, its fonts emitted, a preload of one (9b B1)', () => {
  const at = join(process.cwd(), 'packages/toolchain/test/.out/css-theme')
  const font = Buffer.from('wOF2 not really a font')
  let server: Awaited<ReturnType<typeof dev>>
  beforeAll(async () => {
    rmSync(at, { recursive: true, force: true })
    write('package.json', JSON.stringify({ name: 'css-theme', private: true, type: 'module', dependencies: { '@qatjs/core': '*', 'theme-pkg': '*' } }), at)
    write('node_modules/theme-pkg/package.json', JSON.stringify({ name: 'theme-pkg', version: '1.0.0', exports: { './theme.css': './theme.css', './*': './*' } }), at)
    write('node_modules/theme-pkg/theme.css', "@import './fonts.css';\n:root { --accent: #36c; }\n", at)
    write('node_modules/theme-pkg/fonts.css', "@font-face { font-family: 'T'; src: url(./f/t.woff2) format('woff2'); }\n", at)
    mkdirSync(join(at, 'node_modules/theme-pkg/f'), { recursive: true })
    writeFileSync(join(at, 'node_modules/theme-pkg/f/t.woff2'), font)
    write('index.html', '<!doctype html><html><head><link rel="preload" href="theme-pkg/f/t.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/src/app.css"></head><body><script type="module" src="/src/main.js"></script></body></html>', at)
    write('src/app.css', "@import 'theme-pkg/theme.css';\nbody { color: var(--accent); }\n", at)
    write('src/main.js', 'document.body.append("x")\n', at)
    server = await dev({ root: at, port: 0, log: null })
  })
  afterAll(() => server?.close())

  it('qatjs dev: the import and the preload point at /@modules/, which serves the files', async () => {
    expect(await (await fetch(server.url + '/src/app.css')).text()).toContain("@import '/@modules/theme-pkg/theme.css';")
    expect(await (await fetch(server.url + '/')).text()).toContain('<link rel="preload" href="/@modules/theme-pkg/f/t.woff2"')
    expect(Buffer.from(await (await fetch(server.url + '/@modules/theme-pkg/f/t.woff2')).arrayBuffer()).equals(font)).toBe(true)
  })

  it('qatjs compress: the imports inlined, the font emitted once by its content, the sheet and the preload naming it', async () => {
    await compress({ root: at, log: null })
    const fonts = readdirSync(join(at, 'dist/assets')).filter((f) => f.endsWith('.woff2'))
    expect(fonts).toHaveLength(1)
    expect(fonts[0]).toMatch(/^t-[\w-]{8}\.woff2$/)
    expect(readFileSync(join(at, 'dist/assets', fonts[0])).equals(font)).toBe(true)
    const sheet = readdirSync(join(at, 'dist/assets')).find((f) => /^app-.*\.css$/.test(f))!
    const css = readFileSync(join(at, 'dist/assets', sheet), 'utf8')
    expect(css).not.toContain('@import')
    expect(css).toContain(`url(/assets/${fonts[0]})`)
    expect(css).toContain('--accent')
    expect(readFileSync(join(at, 'dist/index.html'), 'utf8')).toContain(`<link rel="preload" href="/assets/${fonts[0]}"`)
  })
})

describe('a component’s plain CSS import (qat/ui’s theme files) in a build', () => {
  it('compresses: Rolldown is not handed CSS to bundle, and the rules reach dist/', async () => {
    const at = join(process.cwd(), 'packages/toolchain/test/.out/css-plain')
    rmSync(at, { recursive: true, force: true })
    write('package.json', JSON.stringify({ name: 'css-plain', private: true, type: 'module', dependencies: { '@qatjs/core': '*' } }), at)
    write('index.html', '<!doctype html><html><head></head><body><script type="module" src="/src/main.js"></script></body></html>', at)
    write('src/main.js', "import { render } from '@qatjs/core'\nimport B from './ui/b.qx'\nrender(B, document.body)\n", at)
    write('src/ui/b.qx', "import './b.css'\nexport default function B() {\n  return <button class=\"ui-b\">b</button>\n}\n", at)
    write('src/ui/b.css', '.ui-b { color: rgb(1, 2, 3); }\n', at)
    await compress({ root: at, log: null })
    const out = [readFileSync(join(at, 'dist/index.html'), 'utf8'), ...readdirSync(join(at, 'dist/assets')).filter((f) => f.endsWith('.css')).map((f) => readFileSync(join(at, 'dist/assets', f), 'utf8'))].join('\n')
    expect(out).toMatch(/\.ui-b\{color:#010203\}/)
  })
})
