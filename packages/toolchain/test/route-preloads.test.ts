// A route's own files asked for as its page arrives (D359). `qatjs compress` named, in index.html,
// the entry and what it imports; the route's layouts and its page were found only when the route
// table had run — three round trips one after another on a slow connection, for files known at
// build time. Found by benchmarks/compare: the same app's first paint on a slow 4G was 636 ms in
// Qat against 436 in Preact, with fewer bytes; with the files asked for at once, 484.
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { beforeAll, expect, it } from 'vitest'
import { compress } from '../src/compress.js'

const root = join(process.cwd(), 'packages/toolchain/test/.out/route-preloads')
const FILES: Record<string, string> = {
  'package.json': JSON.stringify({ name: 'route-preloads', private: true, type: 'module', dependencies: { '@qatjs/core': '*', '@qatjs/router': '*' } }),
  'index.html': '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title><link rel="stylesheet" href="/src/app.css"></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>',
  // (a sheet large enough to stay a file: a small one is written into the page, D362)
  'src/app.css': Array.from({ length: 400 }, (_, i) => `.c${i} { color: rgb(${i % 255}, 0, 0) }`).join('\n'),
  'src/main.js': "import { render } from '@qatjs/core'\nimport routes from './routes.js'\nrender(routes, document.getElementById('app'))\n",
  'src/routes.js': "import { layout, page, router } from '@qatjs/router'\nexport default router({ '/': layout('./shell.qx', { '/': page('./home.qx'), '/item/:id': page('./item.qx'), '/docs/**': page('./docs.qx'), '*': page('./missing.qx') }) })\n",
  'src/shared.js': 'export const words = ["shared", "by", "two", "pages"]\n',
  'src/shell.qx': 'export default function Shell() {\n  return <main><qat-outlet /></main>\n}\n',
  'src/home.qx': "import { words } from './shared.js'\nexport default function Home() {\n  return <p id=\"home\">{words.join(' ')}</p>\n}\n",
  'src/item.qx': "import { params } from '@qatjs/router'\nimport { words } from './shared.js'\nexport default function Item() {\n  return <p id=\"item\">{params().id} {words.length}</p>\n}\n",
  'src/docs.qx': 'export default function Docs() {\n  return <p id="docs">docs</p>\n}\n',
  'src/missing.qx': 'export default function Missing() {\n  return <p id="missing">no</p>\n}\n',
}
let html = ''
beforeAll(async () => {
  rmSync(root, { recursive: true, force: true })
  for (const [f, text] of Object.entries(FILES)) mkdirSync(dirname(join(root, f)), { recursive: true }), writeFileSync(join(root, f), text)
  mkdirSync(join(root, 'node_modules/@qatjs'), { recursive: true })
  for (const [name, dir] of [['core', 'qat'], ['router', 'router']]) symlinkSync(join(process.cwd(), 'packages', dir), join(root, 'node_modules/@qatjs', name), 'junction')
  await compress({ root, log: null })
  html = readFileSync(join(root, 'dist/index.html'), 'utf8')
}, 60_000)

/** the files the page's script asks for at `path` */
const asked = (path: string): string[] => {
  const m = /\}\)\(location\.pathname,(\[.*?\]),(\[\[.*\]\])\)<\/script>/.exec(html)!
  const files: string[] = JSON.parse(m[1])
  const table: [string, number[]][] = JSON.parse(m[2])
  const row = table.find(([re]) => new RegExp(re).test(path))
  return row ? row[1].map((i) => files[i].replace(/-[\w-]{8}\.js$/, '.js')) : []
}

it('the page asks for the files of the route it is opened at: its layout, its page and what they import', () => {
  expect(asked('/').sort()).toEqual(['/assets/home.js', '/assets/shared.js', '/assets/shell.js'])
  expect(asked('/item/7').sort()).toEqual(['/assets/item.js', '/assets/shared.js', '/assets/shell.js'])
  expect(asked('/item/7/').sort()).toEqual(asked('/item/7').sort())
  expect(asked('/docs/a/b').sort()).toEqual(['/assets/docs.js', '/assets/shell.js'])
  expect(asked('/docs').sort()).toEqual(['/assets/docs.js', '/assets/shell.js'])
  // (a path of another route, or of none in the table, asks for nothing of these)
  expect(asked('/item')).toEqual([])
  expect(asked('/items/7')).toEqual([])
})
it('before the page’s stylesheet (a script after one waits for it), and after its import map', () => {
  const at = (s: string) => html.indexOf(s)
  expect(at('(location.pathname,')).toBeGreaterThan(0)
  expect(at('(location.pathname,')).toBeLessThan(at('rel="stylesheet"'))
  if (at('type="importmap"') >= 0) expect(at('type="importmap"')).toBeLessThan(at('(location.pathname,'))
  // (what the entry imports is still named as it was: those are every route's)
  expect(html).toMatch(/<link rel="modulepreload" href="\/assets\/routes-/)
})
it('the entry and what it imports are asked for from the head, where its script is at the end of the body (D362)', () => {
  // (a page of 500 rows is a long way to its last line: the script there was found when the last
  // of the page had arrived, and its file — 95 bytes — was a round trip nothing could start before)
  const head = html.slice(0, html.indexOf('</head>'))
  expect(head).toMatch(/<link rel="modulepreload" href="\/assets\/main-[\w-]{8}\.js"/)
  expect(head).toMatch(/<link rel="modulepreload" href="\/assets\/routes-/)
  expect(head).toMatch(/<link rel="modulepreload" href="\/assets\/qat-/)
  // (each once, and the script where it was written)
  expect(html.match(/rel="modulepreload" href="\/assets\/routes-/g)).toHaveLength(1)
  expect(html.indexOf('<script type="module" src="/assets/main-')).toBeGreaterThan(html.indexOf('<body'))
  if (html.includes('type="importmap"')) expect(html.indexOf('type="importmap"')).toBeLessThan(html.indexOf('rel="modulepreload"'))
})
