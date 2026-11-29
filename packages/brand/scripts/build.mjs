// @qatjs/brand from the design (9b B1; Claude Design "Qat frontend framework identity",
// `Brand Mark v2.dc.html` etag 1792672861014017, `svg/v2/` etag 1792672869944764):
//   svg/  the mark (currentColor, black, white, 16 px grid, three bands for the signal), favicons,
//         app icons (light, dark), the wordmark and lockups (horizontal, stacked, mark-for-q) with
//         "qat" outlined from Inter SemiBold — no font needed where they are shown
//   png/  favicon 16/32/180/512, extension icon 128/256, social 1200×630 — rendered by Chrome
//   signal.css  the one-time signal (docs landing only)
//
//   node packages/brand/scripts/build.mjs           write them (PNGs need Chrome: Playwright's channel)
//   node packages/brand/scripts/build.mjs --check   exit 1 if an SVG or signal.css on disk differs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import opentype from 'opentype.js'

const brand = join(dirname(fileURLToPath(import.meta.url)), '..')
const repo = join(brand, '../..')

/** the three bands on the 24-unit grid (Construction: r 10, bands 6, 4 and 6 tall, 2-unit gaps, the bottom one flat to x = 23) */
const BANDS = ['M2.835 8A10 10 0 0 1 21.165 8Z', 'M2.202 10A10 10 0 0 0 2.202 14H21.798A10 10 0 0 0 21.798 10Z', 'M2.835 16A10 10 0 0 0 12 22H23V16Z']
const MARK = BANDS.join('')
const svg = (viewBox, body, size = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"${size}>${body}</svg>\n`
const n = (x) => +x.toFixed(3)

/** "qat" (or "at") outlined: Inter SemiBold, tracking −0.02 em, its baseline at `y` */
function word(text, x, y, size) {
  const b = readFileSync(join(brand, 'node_modules/@fontsource/inter/files/inter-latin-600-normal.woff'))
  const font = opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
  const scale = size / font.unitsPerEm
  const glyphs = [...text].map((c) => font.charToGlyph(c))
  const parts = []
  let at = x
  glyphs.forEach((g, i) => {
    parts.push(g.getPath(at, y, size).toPathData(3))
    const kern = i < glyphs.length - 1 ? font.getKerningValue(g, glyphs[i + 1]) : 0
    at += (g.advanceWidth + kern) * scale - 0.02 * size
  })
  const box = { x0: x, x1: at + 0.02 * size, top: y - (font.tables.os2.sCapHeight / font.unitsPerEm) * size, bottom: y - (font.descender / font.unitsPerEm) * size }
  return { d: parts.join(''), box, capHeight: font.tables.os2.sCapHeight / font.unitsPerEm }
}

export function build() {
  // the mark's visible height is 20 units (y 2–22); the wordmark's cap height equals it, the gap is a quarter
  const CAP = 1490 / 2048
  const fs = 20 / CAP
  const gap = 5
  const horizontal = (() => {
    const w = word('qat', 24 + gap, 22, fs)
    const vb = `0 ${n(Math.min(0, w.box.top))} ${n(w.box.x1)} ${n(w.box.bottom - Math.min(0, w.box.top))}`
    return (fill) => svg(vb, `<path fill="${fill}" d="${MARK}"/><path fill="${fill}" d="${w.d}"/>`)
  })()
  const replacesQ = (() => {
    // (the mark is the q: "at" follows at the stacked gap of 6 px in 66, 2.2 units)
    const w = word('at', 24 + 2.2, 22, fs)
    const vb = `0 0 ${n(w.box.x1)} 24`
    return (fill) => svg(vb, `<path fill="${fill}" d="${MARK}"/><path fill="${fill}" d="${w.d}"/>`)
  })()
  const stacked = (() => {
    // (Lockups: mark 96 over "qat" at 56 with a 20 gap — in mark units, text 14 and gap 5)
    const size = 14
    const probe = word('qat', 0, 0, size)
    const width = probe.box.x1
    const w = word('qat', 12 - width / 2, 24 + 5 + probe.capHeight * size, size)
    const x0 = Math.min(0, w.box.x0)
    const vb = `${n(x0)} 0 ${n(Math.max(24, w.box.x1) - x0)} ${n(w.box.bottom)}`
    return (fill) => svg(vb, `<path fill="${fill}" d="${MARK}"/><path fill="${fill}" d="${w.d}"/>`)
  })()
  const tile = (bg, fg, size) => svg('0 0 24 24', `<rect width="24" height="24" rx="4" fill="${bg}"/><g transform="translate(3.6 3.6) scale(0.7)"><path fill="${fg}" d="${MARK}"/></g>`, size)
  const files = {
    // the design's own files, as they are
    'svg/mark.svg': readFileSync(join(repo, 'design/svg/v2/qat-mark.svg'), 'utf8'),
    'svg/mark-black.svg': readFileSync(join(repo, 'design/svg/v2/qat-mark-black.svg'), 'utf8'),
    'svg/mark-white.svg': readFileSync(join(repo, 'design/svg/v2/qat-mark-white.svg'), 'utf8'),
    'svg/mark-16.svg': readFileSync(join(repo, 'design/svg/v2/qat-mark-16.svg'), 'utf8'),
    'svg/favicon.svg': readFileSync(join(repo, 'design/svg/v2/qat-favicon.svg'), 'utf8'),
    'svg/favicon-16.svg': readFileSync(join(repo, 'design/svg/v2/qat-favicon-16.svg'), 'utf8'),
    'svg/app-icon.svg': readFileSync(join(repo, 'design/svg/v2/qat-app-icon.svg'), 'utf8'),
    // (the favicon `qatjs init` writes: the toolchain is published and @qatjs/brand is not, so it
    // carries a copy — the mark drawn for 16 px, which is the size a tab shows it at: the larger
    // drawing's three bands run together there)
    '../toolchain/templates/favicon.svg': readFileSync(join(repo, 'design/svg/v2/qat-favicon-16.svg'), 'utf8'),
    // (Brand Mark v2 "Favicon and app icon": the dark app icon, light tile on dark)
    'svg/app-icon-dark.svg': tile('#F2F2F0', '#0E0E0F', ' width="512" height="512"'),
    // the bands apart, for the signal
    'svg/mark-bands.svg': svg('0 0 24 24', BANDS.map((d) => `<path fill="currentColor" d="${d}"/>`).join(''), ' class="qat-signal" width="24" height="24" aria-hidden="true"'),
    'svg/wordmark.svg': (() => {
      const w = word('qat', 0, 0, fs)
      return svg(`0 ${n(w.box.top)} ${n(w.box.x1)} ${n(w.box.bottom - w.box.top)}`, `<path fill="currentColor" d="${w.d}"/>`)
    })(),
    'svg/lockup-horizontal.svg': horizontal('currentColor'),
    'svg/lockup-horizontal-black.svg': horizontal('#111111'),
    'svg/lockup-horizontal-white.svg': horizontal('#F2F2F0'),
    'svg/lockup-stacked.svg': stacked('currentColor'),
    'svg/lockup-mark-for-q.svg': replacesQ('currentColor'),
    // the signal (Brand Mark v2 "The signal"): once, top to bottom, the layers light and return; still with reduced motion
    'signal.css': `/* @qatjs/brand: the signal — once, on the docs landing only. Light passes through the bands top to bottom and leaves them as they were. */
@keyframes qat-signal { 0% { fill: currentColor } 20% { fill: var(--accent) } 100% { fill: currentColor } }
.qat-signal path { animation: qat-signal 320ms ease-out 1 both }
.qat-signal path:nth-child(2) { animation-delay: 80ms }
.qat-signal path:nth-child(3) { animation-delay: 160ms }
@media (prefers-reduced-motion: reduce) { .qat-signal path { animation: none } }
`,
  }
  return files
}

/** the PNGs: [file, svg file, width, height, background] */
const PNGS = [
  ['png/favicon-16.png', 'svg/favicon-16.svg', 16, 16],
  ['png/favicon-32.png', 'svg/favicon.svg', 32, 32],
  ['png/apple-touch-icon-180.png', 'svg/favicon.svg', 180, 180],
  ['png/favicon-512.png', 'svg/favicon.svg', 512, 512],
  ['png/extension-128.png', 'svg/app-icon.svg', 128, 128],
  ['png/extension-256.png', 'svg/app-icon.svg', 256, 256],
]

async function renderPngs() {
  const { chromium } = await import('@playwright/test')
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 })
    for (const [out, src, w, h] of PNGS) {
      await page.setViewportSize({ width: w, height: h })
      await page.setContent(`<style>html,body{margin:0;background:transparent}img{display:block;width:${w}px;height:${h}px}</style><img src="data:image/svg+xml;base64,${Buffer.from(readFileSync(join(brand, src))).toString('base64')}">`)
      await page.locator('img').evaluate((img) => img.decode())
      writeFileSync(join(brand, out), await page.screenshot({ omitBackground: true }))
    }
    // the social card: the horizontal lockup on the page colour, nothing else (Lockups: never a tagline)
    await page.setViewportSize({ width: 1200, height: 630 })
    await page.setContent(`<style>html,body{margin:0;height:100%;background:#FBFBFA;display:grid;place-items:center;color:#111111}img{display:block;height:180px}</style><img src="data:image/svg+xml;base64,${Buffer.from(readFileSync(join(brand, 'svg/lockup-horizontal-black.svg'))).toString('base64')}">`)
    await page.locator('img').evaluate((img) => img.decode())
    writeFileSync(join(brand, 'png/social-1200x630.png'), await page.screenshot())
  } finally {
    await browser.close()
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = build()
  if (process.argv.includes('--check')) {
    const drift = Object.entries(files).filter(([rel, text]) => !existsSync(join(brand, rel)) || readFileSync(join(brand, rel), 'utf8') !== text).map(([rel]) => rel)
    const missing = [...PNGS.map(([f]) => f), 'png/social-1200x630.png'].filter((f) => !existsSync(join(brand, f)))
    if (drift.length || missing.length) {
      console.error(`brand --check: out of date, run node packages/brand/scripts/build.mjs: ${[...drift, ...missing].join(', ')}`)
      process.exit(1)
    }
    console.log('@qatjs/brand: in step with design/')
  } else {
    for (const [rel, text] of Object.entries(files)) mkdirSync(dirname(join(brand, rel)), { recursive: true }), writeFileSync(join(brand, rel), text)
    mkdirSync(join(brand, 'png'), { recursive: true })
    await renderPngs()
    console.log(`@qatjs/brand: ${Object.keys(files).length} files, ${PNGS.length + 1} PNGs`)
  }
}
