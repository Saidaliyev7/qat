// The `qat` command. Phase 2b: `check` (compiler + TypeScript), `dts`, `lsp`; the rest arrive in Phase 4.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { check, toJSON } from '@qat/compiler'

const IGNORE = new Set(['node_modules', 'dist', '.git'])

function files(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (IGNORE.has(name) || name.startsWith('.')) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) files(p, out)
    else if (/\.qx(\.(ts|js))?$/.test(name)) out.push(p)
  }
  return out
}

function lintConfig(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).qat?.lint
  } catch {
    return undefined
  }
}

const USAGE = `usage: qat <command>

  check [dir] [--json] [--no-types]
          diagnostics for every .qx file: syntax, macros, lints, component protocol, and TypeScript
          (on the tsconfig.json under dir, if any)
          --json       print [{ file, line, col, code, severity, message, fix? }]
          --no-types   skip TypeScript (no typescript install needed)
  dts [dir] [--out dir]
          write <name>.qx.d.ts for every .qx file (next to it, or every declaration into --out)
  lsp     the .qx language server, on stdio (for editors)
  dev [dir] [--port 5173] [--proxy /api=http://localhost:3000] [--mode development] [--no-hmr]
      [--remote payments=http://localhost:5174] [--shell https://portal.example [--token t] [--no-open]]
          the dev server: per-file transforms, an import map over node_modules, HMR
          --remote     a federation shell: load that remote from another URL (dev only)
          --shell      a federation remote: open that (production) shell with this remote from here
  compress [dir] [--out dist] [--mode production] [--sourcemap | --sourcemap hidden] [--analyze]
          the production build (Rolldown): route chunks, hashes, extracted CSS, a preload manifest
  preview [dir] [--port 4173]
          serve dist/ as it will be deployed
  init [dir] [--shell | --remote <name>]
          a new app with no config file; --shell / --remote add qat.federate.js (federation)
  federate [dir] [--out dist] [--mode production]
          the federated build (qat.federate.js): exposes as entries, shared packages built once,
          and qat.json, the manifest other apps load
  migrate <dir> [--to tsx|qx] [--dry] [--json] [--write-package] | migrate <dir> --audit [--json]
          React → Qat in place, with the React → Qat dictionary; what it cannot convert is marked
          // TODO:qat with the original. The default target is standard .tsx (the smaller diff);
          --to qx goes all the way to .qx. --audit classifies each dependency instead;
          --write-package rewrites package.json from it (replaced packages out, Qat's in)`

/** @returns the exit code */
export async function main(args) {
  const [cmd, ...rest] = args
  const VALUE = new Set(['--out', '--to', '--port', '--proxy', '--mode', '--sourcemap', '--remote', '--shell', '--token'])
  const dir = resolve(rest.find((a, i) => !a.startsWith('--') && !VALUE.has(rest[i - 1])) ?? '.')
  const opt = (name) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined)
  const all = (name) => rest.flatMap((a, i) => (a === name ? [rest[i + 1]] : []))
  if (cmd === 'compress') {
    const { compress } = await import('./compress.js')
    const sm = rest.includes('--sourcemap') ? (opt('--sourcemap') === 'hidden' ? 'hidden' : true) : false
    await compress({ root: dir, out: opt('--out') ?? 'dist', mode: opt('--mode') ?? 'production', sourcemap: sm, analyze: rest.includes('--analyze') })
    return 0
  }
  if (cmd === 'init') {
    const { init } = await import('./init.js')
    init(dir, { shell: rest.includes('--shell'), remote: opt('--remote') ?? null })
    return 0
  }
  if (cmd === 'federate') {
    // the federated build: compress with qat.federate.js (exposes, shared packages, qat.json)
    const { readFederation } = await import('./federation.js')
    if (!(await readFederation(dir))) {
      console.error(`qat federate: no qat.federate.js in ${dir}`)
      return 1
    }
    const { compress } = await import('./compress.js')
    const r = await compress({ root: dir, out: opt('--out') ?? 'dist', mode: opt('--mode') ?? 'production', analyze: rest.includes('--analyze') })
    console.log(`qat.json → ${relative(process.cwd(), join(r.outDir, 'qat.json'))}`)
    return 0
  }
  if (cmd === 'preview') {
    const { preview } = await import('./preview.js')
    await preview({ root: dir, out: opt('--out') ?? 'dist', port: Number(opt('--port') ?? 4173) })
    return new Promise(() => {})
  }
  if (cmd === 'dev') {
    const { dev } = await import('./dev.js')
    const remotes = Object.fromEntries(all('--remote').map((r) => r.split(/=(.*)/).slice(0, 2)))
    const s = await dev({ root: dir, port: Number(opt('--port') ?? 5173), proxy: all('--proxy'), mode: opt('--mode') ?? 'development', hmr: !rest.includes('--no-hmr'), remotes, shell: opt('--shell'), token: opt('--token') })
    if (s.shellURL && !rest.includes('--no-open') && !process.env.QAT_NO_OPEN) {
      const { spawn } = await import('node:child_process')
      spawn(process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open', [s.shellURL], { stdio: 'ignore', detached: true }).unref()
    }
    return new Promise(() => {})
  }
  if (cmd === 'check') return checkCommand(dir, rest)
  if (cmd === 'dts') {
    const { emitDeclarations } = await import('@qat/language')
    const out = rest.includes('--out') ? resolve(rest[rest.indexOf('--out') + 1]) : undefined
    const written = emitDeclarations(dir, out)
    for (const f of written) console.log(f)
    console.log(`${written.length} declaration files`)
    return 0
  }
  if (cmd === 'migrate') {
    const { migrate } = await import('./migrate.js')
    const to = rest.includes('--to') ? rest[rest.indexOf('--to') + 1] : 'tsx'
    if (to !== 'tsx' && to !== 'qx') return console.error(`qat migrate: --to tsx or --to qx (got ${to})`), 1
    return migrate(dir, { to, audit: rest.includes('--audit'), json: rest.includes('--json'), dry: rest.includes('--dry'), writePackage: rest.includes('--write-package') })
  }
  if (cmd === 'lsp') {
    if (!process.argv.some((a) => a.startsWith('--stdio') || a.startsWith('--node-ipc') || a.startsWith('--socket'))) process.argv.push('--stdio')
    await import('@qat/language/server')
    return new Promise(() => {}) // runs until the editor disconnects
  }
  console.log(USAGE)
  return cmd ? 1 : 0
}

async function checkCommand(dir, rest) {
  const json = rest.includes('--json')
  let diagnostics
  let count
  if (rest.includes('--no-types')) {
    const sources = {}
    for (const f of files(dir)) sources[relative(dir, f)] = readFileSync(f, 'utf8')
    diagnostics = check(sources, { lint: lintConfig(dir) })
    count = Object.keys(sources).length
  } else {
    const { checkAll } = await import('@qat/language')
    diagnostics = await checkAll(dir, { lint: lintConfig(dir) })
    count = files(dir).length
  }
  if (json) console.log(JSON.stringify(diagnostics.map(toJSON), null, 2))
  else {
    for (const d of diagnostics) console.log(`${d.file}:${d.line}:${d.col} ${d.severity} ${d.code} ${d.message}${d.fix ? `\n  fix: ${d.fix.message}` : ''}`)
    const errors = diagnostics.filter((d) => d.severity === 'error').length
    console.log(`${count} files, ${errors} errors, ${diagnostics.length - errors} warnings`)
  }
  return diagnostics.some((d) => d.severity === 'error') ? 1 : 0
}
