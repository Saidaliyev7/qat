// Resume in a real browser, over generated JSX shapes (D333). The server's nodes are claimed in
// the order the client makes its own, and the compiler makes a string after the nodes around it:
// each new shape of content can disagree — `<span/> <Badge/>` in a branch did (D328), and
// happy-dom, which the resume tests run in, does not throw where Chrome does. Here every pair and
// triple of the parts a template is made of — an element, a text, a space, a dynamic value, a
// component, a branch, a branch with an else, a list — in four places (an element's children, a
// branch, a component's children, a list's row) is rendered on the server, resumed in Chrome and
// used: the text and the elements are what they should be before and after a state changes, and
// nothing is logged as an error. Beside them: an error boundary and a Portal among the parts, a
// component's named slot among the places, a `<Head>` on every page, and the pairs again on pages
// rendered as islands.
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, type Browser } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'

const dir = join(process.cwd(), 'packages/toolchain/test/.out/resume-shapes')
const range = '^' + JSON.parse(readFileSync(join(process.cwd(), 'packages/toolchain/package.json'), 'utf8')).version
const USES = { '@qatjs/core': 'qat', '@qatjs/router': 'router', '@qatjs/load': 'load', '@qatjs/server': 'server', '@qatjs/resume': 'resume', '@qatjs/head': 'head' }

/** a part of a template: its source, its text for a value of `n`, how many elements it is */
interface Part { src: string; text: (n: number) => string; els: (n: number) => number }
const PARTS: Record<string, Part> = {
  E: { src: '<b>e</b>', text: () => 'e', els: () => 1 },
  T: { src: 'txt', text: () => 'txt', els: () => 0 },
  S: { src: ' ', text: () => '', els: () => 0 },
  D: { src: '{String(n)}', text: (n) => '' + n, els: () => 0 },
  C: { src: '<Badge>{`c${n}`}</Badge>', text: (n) => 'c' + n, els: () => 1 },
  I: { src: '{if (n > 0)}<i>i</i>{/if}', text: () => 'i', els: () => 1 },
  J: { src: '{if (n > 1)}<u>j</u>{else}<s>k</s>{/if}', text: (n) => (n > 1 ? 'j' : 'k'), els: () => 1 },
  F: { src: '{for (const x of [n, n + 1])}<em key={x}>{String(x)}</em>{/for}', text: (n) => `${n}${n + 1}`, els: () => 2 },
}
/** parts tried beside the eight, in pairs and in the middle of a triple: an error boundary, a Portal (its content is elsewhere) */
const MORE: Record<string, Part> = {
  X: { src: '{try}<i>{`x${n}`}</i>{catch (e)}<s>failed</s>{/try}', text: (n) => 'x' + n, els: () => 1 },
  P: { src: '<Portal to="#outside"><mark>{String(n)}</mark></Portal>', text: () => '', els: () => 0 },
}
Object.assign(PARTS, MORE)
/** where a run of parts is put: its source around it, and the elements the place itself adds */
const PLACES: Record<string, { wrap: (inner: string) => string; els: number }> = {
  children: { wrap: (x) => x, els: 0 },
  branch: { wrap: (x) => `{if (n)}${x}{/if}`, els: 0 },
  component: { wrap: (x) => `<Box>${x}</Box>`, els: 1 },
  row: { wrap: (x) => `{for (const k of [1])}<p key={k}>${x}</p>{/for}`, els: 1 },
  // (a component with a named slot: its children, then what was given for `foot` — section, footer, span)
  slot: { wrap: (x) => `<Frame>${x}<span slot="foot">f</span></Frame>`, els: 3 },
}
const keys = Object.keys(PARTS).filter((k) => !(k in MORE))
const more = Object.keys(MORE)
// (two texts side by side are one text: not a shape of their own)
const distinct = (r: string) => !/[TS][TS]/.test(r)
const pairs = keys.flatMap((a) => keys.map((b) => a + b)).filter(distinct)
const runs = [...pairs, ...keys.flatMap((a) => keys.flatMap((b) => keys.map((c) => a + b + c))).filter(distinct)]
/** the further parts: beside each of the eight, and between two of them */
const further = more.flatMap((m) => [...keys.flatMap((a) => [a + m, m + a]), ...keys.flatMap((a) => keys.map((b) => a + m + b))])
interface Shape { id: string; run: string; place: string; src: string }
const shape = (place: string, run: string, i: number): Shape => ({ id: `${place}-${run}-${i}`, run, place, src: PLACES[place].wrap([...run].map((k) => PARTS[k].src).join('')) })
const SHAPES: Shape[] = [
  ...['children', 'branch', 'component', 'row'].flatMap((place) => runs.map((run, i) => shape(place, run, i))),
  ...['children', 'branch', 'component'].flatMap((place) => further.map((run, i) => shape(place, run, 5000 + i))),
  ...pairs.map((run, i) => shape('slot', run, i)),
]
/** the pairs again, in every place, on pages rendered as islands */
const ISLANDS: Shape[] = Object.keys(PLACES).flatMap((place) => [...pairs, ...more.flatMap((m) => keys.map((a) => a + m))].map((run, i) => shape(place, run, 9000 + i)))
const PER_PAGE = 120
const chunk = (all: Shape[]) => Array.from({ length: Math.ceil(all.length / PER_PAGE) }, (_, i) => all.slice(i * PER_PAGE, (i + 1) * PER_PAGE))
/** each page: its shapes and how its route is rendered */
const PAGES: { shapes: Shape[]; mode: 'server' | 'island' }[] = [...chunk(SHAPES).map((shapes) => ({ shapes, mode: 'server' as const })), ...chunk(ISLANDS).map((shapes) => ({ shapes, mode: 'island' as const }))]
const expected = (s: Shape, n: number) => ({ text: [...s.run].map((k) => PARTS[k].text(n)).join('') + (s.place == 'slot' ? 'f' : ''), els: [...s.run].reduce((sum, k) => sum + PARTS[k].els(n), 0) + PLACES[s.place].els })
/** the Portals of a page: each shows `n` in `#outside` */
const portals = (shapes: Shape[]) => shapes.reduce((sum, s) => sum + [...s.run].filter((k) => k == 'P').length, 0)

let server: { url: string; close: () => Promise<void> }
let browser: Browser

beforeAll(async () => {
  rmSync(dir, { recursive: true, force: true })
  const write = (f: string, text: string) => (mkdirSync(join(dir, f, '..'), { recursive: true }), writeFileSync(join(dir, f), text))
  write('package.json', JSON.stringify({ name: 'resume-shapes', private: true, type: 'module', dependencies: Object.fromEntries(Object.keys(USES).map((n) => [n, range])), devDependencies: { '@qatjs/toolchain': range } }))
  write('index.html', '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>shapes</title></head><body><div id="app"></div><div id="outside"></div><script type="module" src="/src/main.js"></script></body></html>')
  write('src/main.js', "import { render } from '@qatjs/core'\nimport routes from './routes.js'\nrender(routes, document.getElementById('app'))\n")
  write('src/badge.qx', 'export default function Badge(props) {\n  return <b class="badge">{props.children}</b>\n}\n')
  write('src/box.qx', 'export default function Box(props) {\n  return <section>{props.children}</section>\n}\n')
  write('src/frame.qx', 'export default function Frame(props) {\n  return <section>{props.children}<footer>{props.slots?.foot?.()}</footer></section>\n}\n')
  write('src/routes.js', `import { page, router } from '@qatjs/router'\nexport default router({\n${PAGES.map((p, i) => `  '/p${i}': page('./pages/p${i}.qx', { mode: '${p.mode}' }),`).join('\n')}\n})\n`)
  PAGES.forEach(({ shapes }, i) =>
    write(
      `src/pages/p${i}.qx`,
      `import { Head } from '@qatjs/head'\nimport Badge from '../badge.qx'\nimport Box from '../box.qx'\nimport Frame from '../frame.qx'\nexport default function P() {\n  let n = state(1)\n  return (\n    <Head><title>{\`page ${i}, n ${'$'}{n}\`}</title></Head>\n    <main>\n      <button id="more" on:click={() => n++}>more</button>\n${shapes.map((s) => `      <div data-shape="${s.id}">${s.src}</div>`).join('\n')}\n    </main>\n  )\n}\n`,
    ),
  )
  mkdirSync(join(dir, 'node_modules/@qatjs'), { recursive: true })
  for (const [name, folder] of Object.entries(USES)) symlinkSync(join(process.cwd(), 'packages', folder), join(dir, 'node_modules', name), 'junction')
  await compress({ root: dir, log: null })
  const entry = await import(pathToFileURL(join(dir, 'dist/server/entry.mjs')).href + '?t=' + Date.now())
  const { listen } = await import('@qatjs/server/node')
  server = await listen(entry.handler, 0)
  browser = await chromium.launch({ channel: 'chrome' })
}, 180_000)
afterAll(async () => {
  await browser?.close()
  await server?.close()
})

/** each shape's text (spaces out) and element count, as the page has them now */
const READ = `Object.fromEntries([...document.querySelectorAll('[data-shape]')].map((d) => [d.dataset.shape, { text: d.textContent.replace(/\\s+/g, ''), els: d.querySelectorAll('*').length }]))`

describe(`resume in Chrome: ${SHAPES.length} shapes of content, ${ISLANDS.length} more as islands`, () => {
  it('has every pair and triple of the eight parts in four places, the boundary and the Portal beside them, the slot, the islands', () => {
    expect(SHAPES.length).toBeGreaterThan(2500)
    expect(ISLANDS.length).toBeGreaterThan(300)
  })
  for (const [i, { shapes, mode }] of PAGES.entries())
    it(`page ${i} (${mode}): ${shapes[0].id} … ${shapes.at(-1)!.id}`, async () => {
      const page = await browser.newPage()
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message.split('\n')[0]))
      // (but the browser's own request for a favicon, which this app has none of)
      page.on('console', (m) => m.type() === 'error' && !/status of 404/.test(m.text()) && errors.push(m.text().split('\n')[0]))
      try {
        // what the server sent, before any script
        const html = await (await fetch(`${server.url}/p${i}`)).text()
        expect(html).toContain(`data-shape="${shapes[0].id}"`)
        await page.goto(`${server.url}/p${i}`)
        await page.waitForFunction(() => !(self as any).__qatq?.length && document.querySelector('#more'))
        await page.waitForTimeout(150)
        const wrong = async (n: number) => {
          const got: Record<string, { text: string; els: number }> = await page.evaluate(READ)
          return shapes.filter((s) => JSON.stringify(got[s.id]) !== JSON.stringify(expected(s, n))).map((s) => `${s.id}: ${s.src} → ${JSON.stringify(got[s.id])}, expected ${JSON.stringify(expected(s, n))}`)
        }
        /** the page's title (its `<Head>`) and what its Portals show in `#outside` */
        const around = () => page.evaluate(() => [document.title, [...document.querySelectorAll('#outside mark')].map((m) => m.textContent).join('')])
        expect(await wrong(1), 'after resume').toEqual([])
        expect(await around(), 'after resume').toEqual([`page ${i}, n 1`, '1'.repeat(portals(shapes))])
        await page.click('#more')
        await page.waitForTimeout(50)
        expect(await wrong(2), 'after n = 2').toEqual([])
        expect(await around(), 'after n = 2').toEqual([`page ${i}, n 2`, '2'.repeat(portals(shapes))])
        expect(errors).toEqual([])
      } finally {
        await page.close()
      }
    }, 60_000)
})
