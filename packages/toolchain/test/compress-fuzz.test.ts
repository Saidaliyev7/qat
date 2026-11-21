// `qatjs compress` under a random walk (D348): one app, edited, built, its dist/ or its cache taken
// away, its source maps switched on and off — in an order a seed decides. After every build the
// same three things hold: the page asks for the bytes that are there; everything it names is
// there; and dist/ is, byte for byte, what a build from nothing makes of the same sources.
// (D346's bugs were each an order of builds nobody had tried.)
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'

const out = join(process.cwd(), 'packages/toolchain/test/.out')
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
/** the app's sources at a state: each file's text for its edit count */
const SOURCES: Record<string, (k: number) => string | Uint8Array> = {
  'package.json': () => JSON.stringify({ name: 'compress-fuzz', private: true, type: 'module', dependencies: { '@qatjs/core': '*' }, qat: { retain: 0 } }),
  'index.html': () => '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title><link rel="stylesheet" href="/src/global.css"></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>',
  'src/img/pic.png': () => PNG,
  'src/global.css': (k) => `.bg { background: url(./img/pic.png); margin: ${k}px }\n`,
  'src/main.js': () => "import { render } from '@qatjs/core'\nimport App from './app.qx'\nrender(App, document.getElementById('app'))\n",
  'src/app.qx': (k) =>
    `import pic from './img/pic.png'\nimport Widget from './widget.qx'\nexport default function App() {\n  let n = state(${k})\n  const more = async () => (await import('./more.js')).more\n  return <main class="app"><img alt="p" src={pic} /><Widget n={n} /><button on:click={async () => (n = await more())}>{n}</button></main>\n}\n<style>\n.app { background: url('./img/pic.png'); padding: ${k}px }\n</style>\n`,
  'src/widget.qx': (k) => `export default function Widget(props) {\n  return <b class="w" title="v${k}">{props.n}</b>\n}\n<style>\n.w { top: ${k}px }\n</style>\n`,
  'src/more.js': (k) => `export const more = ${7 + k}\n`,
}
const EDITABLE = ['src/global.css', 'src/app.qx', 'src/widget.qx', 'src/more.js']
const SOURCEMAPS = [false, true, 'hidden'] as const

function write(dir: string, edits: Record<string, number>) {
  for (const [f, text] of Object.entries(SOURCES)) {
    const next = text(edits[f] ?? 0)
    const file = join(dir, f)
    mkdirSync(join(file, '..'), { recursive: true })
    // (only what changed is written: the build sees an edit, not a touched tree)
    if (!existsSync(file) || !Buffer.from(next).equals(readFileSync(file))) writeFileSync(file, next)
  }
  if (!existsSync(join(dir, 'node_modules/@qatjs/core'))) {
    mkdirSync(join(dir, 'node_modules/@qatjs'), { recursive: true })
    symlinkSync(join(process.cwd(), 'packages/qat'), join(dir, 'node_modules/@qatjs/core'), 'junction')
  }
}
/** every file of dist/ by its path: its bytes' hash (the build's own records of time and of what it kept aside) */
function tree(dir: string): Record<string, string> {
  const files: Record<string, string> = {}
  const walk = (d: string, at: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name), at + e.name + '/')
      else if (!/^(report|versions|proof|audit)\.json$/.test(at + e.name)) files[at + e.name] = createHash('sha256').update(readFileSync(join(d, e.name))).digest('hex').slice(0, 12)
    }
  }
  walk(join(dir, 'dist'), '')
  return files
}
/** what the page of `dir` names that is not there, or is there with other bytes than it states */
function broken(dir: string): string[] {
  const dist = (f: string) => join(dir, 'dist', f)
  const html = readFileSync(dist('index.html'), 'utf8')
  const bad: string[] = []
  const check = (url: string, sri?: string) => {
    if (!existsSync(dist(url)) || !statSync(dist(url)).isFile()) return void bad.push(`missing ${url}`)
    if (!sri) return
    const [alg, ...rest] = sri.split('-')
    if (createHash(alg).update(readFileSync(dist(url))).digest('base64') !== rest.join('-')) bad.push(`refused ${url}`)
  }
  for (const m of html.matchAll(/(?:href|src)="(\/[^"]+)"(?:[^>]*integrity="([^"]+)")?/g)) check(m[1], m[2])
  const map = /<script type="importmap">(.*?)<\/script>/s.exec(html)
  const im = map ? JSON.parse(map[1]) : {}
  for (const url of Object.values((im.imports ?? {}) as Record<string, string>)) check(url)
  for (const [url, sri] of Object.entries((im.integrity ?? {}) as Record<string, string>)) check(url, sri)
  // (what the sheets show)
  const sheets = readdirSync(dist('assets')).filter((f) => f.endsWith('.css')).map((f) => readFileSync(dist('assets/' + f), 'utf8')).join('\n') + html
  for (const m of sheets.matchAll(/url\(\s*['"]?(\/[^'")\s]+)/g)) check(m[1])
  return bad
}
/** a small seeded generator (mulberry32): the same walk on every machine */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('qatjs compress: a random walk of edits and builds', () => {
  // (11, 17 and 18 found core.json's places taken from the compiled code; eighty seeds were walked when this was written)
  it.each([1, 2, 3, 11, 17, 18])('seed %i: after each of 16 builds the page is whole, and dist/ is a clean build’s', async (seed) => {
    const dir = join(out, `compress-fuzz-${seed}`)
    const ref = join(out, `compress-fuzz-${seed}-ref`)
    rmSync(dir, { recursive: true, force: true })
    rmSync(ref, { recursive: true, force: true })
    const rnd = random(seed)
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]
    const edits: Record<string, number> = {}
    let sourcemap: (typeof SOURCEMAPS)[number] = false
    const walked: string[] = []
    for (let step = 0; step < 16; step++) {
      // one to three things happen between two builds
      for (let k = 1 + Math.floor(rnd() * 3); k--; ) {
        const what = pick(['edit', 'edit', 'edit', 'revert', 'sourcemap', 'no dist', 'no cache'] as const)
        if (what === 'edit') {
          const f = pick(EDITABLE)
          edits[f] = (edits[f] ?? 0) + 1
          walked.push(`edit ${f}`)
        } else if (what === 'revert') {
          const f = pick(EDITABLE)
          edits[f] = Math.max(0, (edits[f] ?? 0) - 1)
          walked.push(`revert ${f}`)
        } else if (what === 'sourcemap') {
          sourcemap = pick(SOURCEMAPS)
          walked.push(`sourcemap ${sourcemap}`)
        } else if (what === 'no dist') {
          rmSync(join(dir, 'dist'), { recursive: true, force: true })
          walked.push('no dist')
        } else {
          rmSync(join(dir, 'node_modules/.qat'), { recursive: true, force: true })
          walked.push('no cache')
        }
      }
      write(dir, edits)
      await compress({ root: dir, log: null, sourcemap })
      const where = `seed ${seed}, build ${step + 1}, after: ${walked.join(' · ')}`
      expect(broken(dir), where).toEqual([])
      // the same sources built from nothing
      rmSync(ref, { recursive: true, force: true })
      cpSync(dir, ref, { recursive: true, filter: (f) => !/[\\/](dist|\.qat)$/.test(f), verbatimSymlinks: true })
      await compress({ root: ref, log: null, sourcemap })
      expect(tree(dir), where).toEqual(tree(ref))
      walked.push('| build')
    }
  }, 300_000)
})
