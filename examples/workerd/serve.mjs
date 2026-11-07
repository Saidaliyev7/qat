// The edge builds in workerd (D207), through miniflare (pinned; installed without its scripts).
// Each app is copied into .out/<app>-<target>/ with `package.json#qat.adapter` set to the target
// (the adapter is the app's own choice: a copy keeps examples/ssr on node), built by `qat
// compress`, and its dist/_worker.js run by workerd with the flags a deployment would set:
//
//   ssr              examples/ssr, edge-cloudflare (nodejs_compat): the progressive-form suite runs on it
//   edge             shell/, edge (no flags): a remote by fragment, and by import (refused: the browser's)
//   edge-cloudflare  shell/, edge-cloudflare (nodejs_compat): the same
//
// each on the port ports.js picked (the environment carries it here). The remote
// (examples/federation/account, its own Node server) is started by
// playwright.config.js; the shells are built once it answers (`qatjs compress` reads its qat.json).
// Static files come from an ASSETS service binding over dist/, as Workers static assets give them.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { Miniflare } from 'miniflare'
import { origin, port } from './ports.js'

const here = import.meta.dirname
const qat = join(here, '../../packages/toolchain/bin/qatjs.js')
/** the compatibility date the workers run with (the pinned workerd's) and each target's flags */
const DATE = '2026-07-30'
const FLAGS = { edge: [], 'edge-cloudflare': ['nodejs_compat'] }

/** copy `from` (its listed files) to .out/<name>-<target>/ with that adapter, and build it */
function build(from, files, name, target, pkg) {
  const root = join(here, '.out', `${name}-${target}`)
  rmSync(root, { recursive: true, force: true })
  mkdirSync(root, { recursive: true })
  for (const f of files) if (existsSync(join(from, f))) cpSync(join(from, f), join(root, f), { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({ ...pkg, qat: { ...pkg.qat, adapter: target } }, null, 2))
  execFileSync(process.execPath, [qat, 'compress', root], { stdio: ['ignore', 'inherit', 'inherit'] })
  return join(root, 'dist')
}

const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.txt': 'text/plain' }

/** dist/'s files as a Workers ASSETS binding answers them */
const assets = (dist) => (request) => {
  const file = join(dist, decodeURIComponent(new URL(request.url).pathname))
  if (!file.startsWith(dist) || !existsSync(file) || statSync(file).isDirectory()) return new Response('Not Found', { status: 404 })
  return new Response(readFileSync(file), { headers: { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' } })
}

async function run(dist, target, port) {
  const mf = new Miniflare({
    // (one module, given whole: miniflare's own module walk stops at federation's computed import())
    modules: [{ type: 'ESModule', path: '_worker.js', contents: readFileSync(join(dist, '_worker.js'), 'utf8') }],
    compatibilityDate: DATE,
    compatibilityFlags: FLAGS[target],
    serviceBindings: { ASSETS: assets(dist) },
    host: 'localhost',
    port,
  })
  const url = await mf.ready
  console.log(`workerd: ${target} build of ${dist} on ${url}`)
  return mf
}

async function until(url, ms = 90_000) {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await new Promise((r) => setTimeout(r, 250)))
    try {
      if ((await fetch(url)).ok) return
    } catch {
      // (not yet)
    }
  throw new Error(`no answer from ${url}`)
}

const ssr = join(here, '../ssr')
const workers = []
workers.push(await run(build(ssr, ['src', 'index.html', 'env.d.ts'], 'ssr', 'edge-cloudflare', JSON.parse(readFileSync(join(ssr, 'package.json'), 'utf8'))), 'edge-cloudflare', port.ssr))

await until(`${origin('account')}/qat.json`)
const shell = { name: 'edge-shell', private: true, type: 'module', dependencies: { '@qatjs/core': 'workspace:*', '@qatjs/router': 'workspace:*', '@qatjs/federate': 'workspace:*', '@qatjs/resume': 'workspace:*', '@qatjs/load': 'workspace:*' } }
for (const target of ['edge', 'edge-cloudflare']) workers.push(await run(build(join(here, 'shell'), ['src', 'index.html', 'qat.federate.js'], 'shell', target, shell), target, port[target]))

const stop = async () => {
  await Promise.allSettled(workers.map((w) => w.dispose()))
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
