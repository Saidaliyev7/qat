// The measurements as tables (results/*.json → the block between the marks in README.md).
//   node measure/report.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { here } from './lib.mjs'

const read = (f) => JSON.parse(readFileSync(join(here, 'results', f), 'utf8'))
const [bytes, load, interact, code, tooling] = ['bytes.json', 'load.json', 'interact.json', 'code.json', 'tooling.json'].map(read)
const NAMES = { qat: 'Qat', react: 'React', preact: 'Preact', solid: 'Solid', vue: 'Vue', svelte: 'Svelte', angular: 'Angular', qwik: 'Qwik' }
const order = Object.keys(NAMES).filter((n) => bytes[n])
const kb = (n) => (n / 1000).toFixed(1)
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map((_, i) => (i ? '--:' : '---')).join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n')
/** rows sorted by a number, the least first, Qat in bold */
const by = (f) => [...order].sort((a, b) => f(a) - f(b))
const name = (n) => (n === 'qat' ? '**Qat**' : NAMES[n])
const out = []
out.push('### What is sent (brotli, bytes on the wire)\n')
out.push(table(['', 'JavaScript, first visit', 'JavaScript, whole app', 'everything, whole app', 'requests, first visit', 'JavaScript to parse'], by((n) => bytes[n].all.js).map((n) => [name(n), kb(bytes[n].first.js) + ' kB', kb(bytes[n].all.js) + ' kB', kb(bytes[n].all.total) + ' kB', bytes[n].first.requests, kb(bytes[n].all.jsRaw) + ' kB'])))
out.push(`\n### A first visit on a slow phone (${load.cpu}, ${load.network}, ${load.protocol}; median of ${load.runs}, ms)\n`)
out.push(table(['', 'first paint', 'largest paint', '500 rows there', 'main thread blocked'], by((n) => load.apps[n].ready.median).map((n) => [name(n), ...['fcp', 'lcp', 'ready', 'blocked'].map((k) => `${load.apps[n][k].median} (${load.apps[n][k].min}–${load.apps[n][k].max})`)])))
out.push(`\n### Using the catalog (${interact.cpu}; from the event to the frame that shows its result; median of ${interact.repeats}, ms)\n`)
out.push(table(['', 'a letter typed', 'the letter deleted', 'sorted by price', 'one favorite', 'the first of each in a page'], by((n) => interact.apps[n].filter.median).map((n) => [name(n), ...['filter', 'clear', 'sort', 'favorite'].map((k) => interact.apps[n][k].median), ['filter', 'clear', 'sort', 'favorite'].map((k) => interact.apps[n].first[k]).join(' / ')])))
out.push('\n### What was written, and what is installed\n')
out.push(table(['', 'lines of app code', 'characters', 'files', 'configuration', 'direct dependencies', 'packages installed', 'node_modules'], by((n) => code[n].app.lines).map((n) => [name(n), code[n].app.lines, code[n].app.chars, code[n].app.files, code[n].config.files ? `${code[n].config.lines} lines in ${code[n].config.files} files` : 'none', code[n].dependencies.direct, code[n].dependencies.installed + (code[n].dependencies.note ? ' ¹' : ''), code[n].dependencies.megabytes ? code[n].dependencies.megabytes + ' MB' : '—'])))
out.push('\n¹ Qat is not on a registry: its packages are packed as they would be published and installed from the tarballs. "Packages installed" is what each lockfile names, every platform\'s build of a native tool among them (72 of Qat\'s 124); `node_modules` is what one machine gets.\n')
out.push(`\n### Each one's own tools (median of ${tooling.runs}, ms)\n`)
out.push(table(['', 'build, nothing kept', 'build, again', 'dev server to the page, first', 'again', 'an edit shows in', 'what was typed is kept', 'the page reloads'], by((n) => tooling.apps[n].dev.first.median).map((n) => { const t = tooling.apps[n]; return [name(n), t.build.cold.median, t.build.warm.median, t.dev.first.median, t.dev.again.median, t.edit?.median ?? '—', t.edit?.stateKept ? 'yes' : 'no', t.edit?.pageReloaded ? 'yes' : 'no'] })))
// (the same app rendered ahead of time, beside the builds that render it in the browser: rendered.mjs)
const rendered = existsSync(join(here, 'results/rendered.json')) ? read('rendered.json') : null
if (rendered) {
  const r = rendered.apps
  const label = (n) => (n.startsWith('qat') ? `**${n === 'qat' ? 'Qat' : 'Qat, static'}**` : NAMES[n.replace('-static', '')] + (n.endsWith('-static') ? ', static' : ''))
  const rows = Object.keys(r).sort((a, b) => Number(b.endsWith('-static')) - Number(a.endsWith('-static')) || r[a].ready.median - r[b].ready.median)
  out.push(`\n### The catalog rendered at build, and in the browser (${rendered.cpu}, ${rendered.network}, ${rendered.protocol}; median of ${rendered.runs})\n`)
  out.push(table(['', 'first paint', '500 rows there', 'a letter typed at once: its result', 'main thread blocked', 'the document', 'JavaScript', 'everything', 'requests'], rows.map((n) => [label(n), r[n].fcp.median, r[n].ready.median, r[n].answered ? r[n].answered.median + (r[n].lost ? ` (never in ${r[n].lost} of ${rendered.runs})` : '') : 'never', r[n].blocked.median, kb(r[n].html.median) + ' kB', kb(r[n].js.median) + ' kB', kb(r[n].total.median) + ' kB', r[n].requests.median])))
  out.push('\nMilliseconds from the start of the visit; bytes as sent (brotli), the data the browser-rendered builds ask for counted in "everything". The letter is typed into the search box as soon as the box and the rows are there; "its result" is when the count says fewer than 500.\n')
}
const text = out.join('\n') + '\n'
const file = join(here, 'README.md')
const doc = readFileSync(file, 'utf8')
const [a, b] = ['<!-- measured -->', '<!-- /measured -->']
writeFileSync(file, doc.slice(0, doc.indexOf(a) + a.length) + '\n\n' + text + '\n' + doc.slice(doc.indexOf(b)))
console.log(text)
