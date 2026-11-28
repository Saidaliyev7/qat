// Resume claims (Phase 14 B): every example that renders on the server, in every mode it builds in,
// opened in Chromium from its `qatjs compress` build — and every node the page adds to its <body>
// from the first byte until it is idle counted (a MutationObserver installed before any script). A
// resumed page claims the server's nodes instead of creating them: the count is 0. What a page adds
// on purpose after its first paint (a deferred load streaming in, a client-only branch) is listed
// with its route, so a non-zero row says which.
//   node scripts/measure/resume-claims.mjs [--only shop,admin] [--json benchmarks/gates/resume-claims.json]
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { chromium } from '../../benchmarks/js-framework-benchmark/node_modules/playwright-core/index.mjs'
import { pathToFileURL } from 'node:url'

const repo = join(import.meta.dirname, '../..')
const qat = join(repo, 'packages/toolchain/bin/qatjs.js')
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d)
const only = arg('--only', null)?.split(',')
const out = arg('--json', null)
const APPS = [
  { app: 'shop', modes: ['server', 'static', 'island'], routes: ['/', '/products', '/products/1', '/cart'] },
  { app: 'admin', modes: [null], routes: ['/orders'] },
  { app: 'docs', modes: [null], routes: ['/', '/docs', '/docs/reactivity', '/ui/button', '/ui/date'] },
  { app: 'ssr', modes: [null], routes: ['/', '/plain', '/elements', '/users', '/teams'] },
  // (14 C: the shell with its three remotes and the vault's notes, as its e2e suite serves them; its
  // server-rendered routes — /log, /widgets and /pay are the browser's by the route table)
  { app: 'everything', modes: ['server', 'island'], routes: ['/', '/orders'], serve: 'e2e/serve.mjs' },
].filter((a) => !only || only.includes(a.app))

/** a `qatjs preview` of the app, ready: its URL and how to stop it */
const preview = (dir, env) =>
  new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [qat, 'preview', dir, '--port', '0'], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
    let text = ''
    const ready = (d) => {
      text += d
      const m = /qatjs preview .* on (http:\/\/\S+)/.exec(text)
      if (m) resolve({ url: m[1].replace(/\/$/, ''), stop: () => p.kill() })
    }
    p.stdout.on('data', ready)
    p.stderr.on('data', ready)
    p.on('exit', (code) => reject(new Error(`qatjs preview exited (${code}): ${text}`)))
  })

/** an app's own servers (its e2e script: it builds too), on the ports it picks: the shell's URL once it answers */
const served = async (dir, script, env) => {
  const { port } = await import(pathToFileURL(join(dir, 'e2e/ports.js')).href)
  const p = spawn(process.execPath, [join(dir, script)], { cwd: dir, env: { ...process.env, ...env }, stdio: ['ignore', 'ignore', 'pipe'] })
  let text = ''
  p.stderr.on('data', (d) => (text = (text + d).slice(-2000)))
  const url = `http://localhost:${port.shell}`
  for (let i = 0; i < 1200; i++) {
    if (p.exitCode !== null) throw new Error(`${script} exited (${p.exitCode}): ${text}`)
    if (await fetch(url + '/').then((r) => r.ok, () => false)) return { url, stop: () => p.kill('SIGTERM') }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`${script}: the shell never answered: ${text}`)
}

/** before any script: every node added under <body>, not a script, style or link, counted with its parent's tag */
const OBSERVE = () => {
  const added = []
  new MutationObserver((list) => {
    for (const m of list)
      for (const n of m.addedNodes) {
        const tag = n.nodeName
        if (/^(SCRIPT|STYLE|LINK|META|TEMPLATE)$/.test(tag) || !document.body?.contains(n)) continue
        // (the parser's own nodes, as the HTML arrives, are not the page's: only after it has loaded)
        if (document.readyState === 'loading') continue
        // (what kind: the router's live region — not a server node at all; an anchor — a marker comment
        // or an empty text node, which HTML cannot carry; content — an element, or text with something in it)
        // a moved one — a server node put back in place, which no claim made again (14 C)
        const kind = tag === 'P' && n.getAttribute?.('aria-live') && m.target === document.body ? 'chrome' : n.nodeType === 8 || (n.nodeType === 3 && !n.textContent.trim()) ? 'anchor' : n.__qat_server ? 'moved' : 'content'
        added.push(kind + ' ' +`${m.target.nodeName.toLowerCase()}${m.target.id ? '#' + m.target.id : m.target.className ? '.' + String(m.target.className).split(' ')[0] : ''} > ${n.nodeType === 1 ? n.outerHTML.slice(0, 160) : n.nodeType === 3 ? `"${n.textContent.trim().slice(0, 40)}"` : '<!--' + n.textContent + '-->'}`)
      }
  }).observe(document, { childList: true, subtree: true })
  // (every node the server sent, marked once the HTML is parsed, before the page's modules run)
  document.addEventListener('readystatechange', () => {
    if (document.readyState !== 'interactive') return
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_ALL)
    for (let n = w.currentNode; n; n = w.nextNode()) n.__qat_server = 1
  })
  window.__qat_added = added
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const rows = []
for (const { app, modes, routes, serve } of APPS) {
  for (const mode of modes) {
    const dir = join(repo, 'examples', app)
    const env = mode ? { QAT_MODE: mode } : {}
    const built = serve ? { status: 0 } : spawnSync(process.execPath, [qat, 'compress', dir], { env: { ...process.env, ...env }, encoding: 'utf8' })
    if (built.status) {
      rows.push({ app, mode, error: built.stderr.split('\n').slice(0, 5).join(' ') })
      continue
    }
    const server = serve ? await served(dir, serve, env) : await preview(dir, env)
    try {
      for (const route of routes) {
        const page = await browser.newPage()
        await page.addInitScript(OBSERVE)
        await page.goto(server.url + route, { waitUntil: 'networkidle' })
        await page.waitForTimeout(500)
        const added = await page.evaluate(() => window.__qat_added)
        const of = (k) => added.filter((a) => a.startsWith(k + ' ')).map((a) => a.slice(k.length + 1))
        const content = of('content')
        rows.push({ app, mode: mode ?? 'as written', route, created: content.length, moved: of('moved').length, anchors: of('anchor').length, chrome: of('chrome').length, nodes: content.slice(0, 40), movedNodes: of('moved').slice(0, 20) })
        console.log(`${app.padEnd(6)} ${String(mode ?? 'as written').padEnd(10)} ${route.padEnd(18)} content ${String(content.length).padStart(3)}  moved ${String(of('moved').length).padStart(3)}  anchors ${String(of('anchor').length).padStart(3)}${content.length ? `  ${content.slice(0, 2).join(', ').slice(0, 150)}` : ''}`)
        await page.close()
      }
    } finally {
      server.stop()
    }
  }
}
await browser.close()
const created = rows.filter((r) => r.created).length
console.log(`\n${rows.length} pages; ${created ? `${created} created content after resume` : 'none created content after resume'}`)
if (out) mkdirSync(dirname(out), { recursive: true }), writeFileSync(out, JSON.stringify({ schema: 1, rows }, null, 2) + '\n')
