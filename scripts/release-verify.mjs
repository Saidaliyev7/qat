// Installs the release tarballs into a fresh project outside the repository, with nothing from the
// workspace, and runs it (D116: nothing is published; this checks what would be).
//
//   node scripts/release-verify.mjs [<version>] [--tarballs <dir>] [--dir <scratch>] [--keep] [--fresh-cache]
//
//   1. `npm exec --package=<create-qatjs.tgz> … -- create-qatjs my-app` in a new scratch directory
//      (os.tmpdir(), or --dir): the initializer from its tarball. Its own dependencies
//      (@qatjs/toolchain → @qatjs/compiler, @qatjs/language → qat) are not on any registry yet, so every
//      Qat tarball is passed as a --package and npm resolves them among themselves.
//   2. The app's qat / @qatjs/* dependencies become `file:` paths to the tarballs, and `overrides`
//      point every Qat package at its tarball, transitive uses included; `npm install`.
//   3. Nothing comes from the workspace: every installed Qat package is a real directory (no link),
//      outside the repository, resolved from its tarball in package-lock.json, with this version.
//   4. `npx qatjs check`, `npx qatjs compress` (dist/index.html, hashed assets), `npx qatjs dev` (serves
//      `/`), `npx qatjs preview` (serves dist/).
//   5. A smoke check in the local Chrome (playwright-core): the page renders its <h1>, the counter
//      button counts, the 404 route renders, with no page errors, in dev and from dist/.
//   6. The other packages into the same project: every `exports`/`bin` target exists, bins are
//      executable, the Node-side packages load (and the compiler compiles), and the runtime
//      packages' entry points type-check in `qatjs check`.
//   7. A federation shell (`create-qatjs my-shell --shell`), built: the boot is inlined from the
//      installed @qatjs/federate, and the page renders.
// Before any of it, each tarball is read: its version, no workspace:/link:/file: specifier left,
// a LICENSE, and built files.
//
// The tarballs come from `node scripts/release-pack.mjs <version>` (release/<version>/). Public
// dependencies (esbuild, rolldown, typescript, …) are downloaded from the registry as in any
// install; `--no-audit --no-fund` keep npm from sending the tree anywhere. Exits 1 on a failure.
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join, relative, resolve, sep } from 'node:path'

const repo = resolve(import.meta.dirname, '..')
const args = process.argv.slice(2)
const option = (/** @type {string} */ name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const positional = args.filter((a, i) => !a.startsWith('--') && !['--tarballs', '--dir'].includes(args[i - 1]))
const version = positional[0] ?? JSON.parse(readFileSync(join(repo, 'packages/qat/package.json'), 'utf8')).version
const tarballs = resolve(option('--tarballs') ?? join(repo, 'release', version))
const keep = args.includes('--keep')
const win = process.platform === 'win32'

const t0 = performance.now()
const log = (/** @type {string} */ s) => console.log(`[${((performance.now() - t0) / 1000).toFixed(1).padStart(5)} s] ${s}`)
/** @type {string[]} */
const failures = []
const check = (/** @type {boolean} */ ok, /** @type {string} */ what) => {
  log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures.push(what)
  return ok
}
const inside = (/** @type {string} */ dir, /** @type {string} */ file) => {
  const r = relative(dir, file)
  return !!r && !r.startsWith('..') && !r.startsWith(sep) && !/^[a-z]:/i.test(r)
}

// ---- the tarballs
if (!existsSync(tarballs)) {
  console.error(`release-verify: no ${tarballs}; run node scripts/release-pack.mjs ${version} first`)
  process.exit(2)
}
/** name → absolute path of its tarball */
const packs = new Map()
for (const f of readdirSync(tarballs).filter((f) => f.endsWith('.tgz'))) {
  const pkg = JSON.parse(execFileSync('tar', ['xzOf', join(tarballs, f), 'package/package.json'], { encoding: 'utf8' }))
  packs.set(pkg.name, join(tarballs, f))
  if (pkg.version !== version) failures.push(`${f}: version ${pkg.version}, expected ${version}`)
  const leftover = JSON.stringify(pkg).match(/"(workspace|link|file):[^"]*"/)
  if (leftover) failures.push(`${f}: package.json still has ${leftover[0]}`)
  const list = execFileSync('tar', ['tzf', join(tarballs, f)], { encoding: 'utf8' }).split('\n')
  if (!list.includes('package/LICENSE')) failures.push(`${f}: no LICENSE`)
  // (@qatjs/ui is its components, copied into an app: no build of its own)
  if (!list.some((l) => /^package\/(dist|src|bin|components)\//.test(l))) failures.push(`${f}: no dist/, src/, bin/ or components/`)
}
for (const f of failures) log(`FAIL ${f}`)
log(`${packs.size} tarballs in ${relative(repo, tarballs) || tarballs} (version ${version})`)
if (!packs.has('create-qatjs') || !packs.has('@qatjs/core') || !packs.has('@qatjs/toolchain')) {
  console.error('release-verify: create-qatjs, qat and @qatjs/toolchain tarballs are required')
  process.exit(2)
}

// ---- a scratch directory outside the repository
const base = resolve(option('--dir') ?? tmpdir())
mkdirSync(base, { recursive: true })
const scratch = mkdtempSync(join(base, 'qat-release-verify-'))
if (inside(repo, scratch) || inside(repo, realpathSync(scratch))) {
  console.error(`release-verify: ${scratch} is inside the repository; pass --dir elsewhere`)
  process.exit(2)
}
const app = join(scratch, 'my-app')
log(`scratch ${scratch}`)
// The tarballs are copied in first: the project then depends on nothing inside the repository, and
// each run's paths are new, so npm exec's cache (keyed by the package specs) never serves a
// create-qatjs installed from an earlier pack of the same name.
mkdirSync(join(scratch, 'tarballs'))
for (const [name, from] of packs) {
  const to = join(scratch, 'tarballs', basename(from))
  copyFileSync(from, to)
  packs.set(name, to)
}

// A clean environment: no pnpm/npm settings of the shell that runs this (pnpm sets npm_config_*,
// which would point npm at the workspace), no NODE_PATH, and npm's own cache under the scratch
// directory only with --fresh-cache (then every public dependency is downloaded again).
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(npm_|pnpm_|NODE_PATH$|NODE_OPTIONS$|INIT_CWD$|PNPM_)/i.test(k)))
if (args.includes('--fresh-cache')) env.npm_config_cache = join(scratch, 'npm-cache')
const npmOpts = ['--no-audit', '--no-fund', '--loglevel=error']
/** runs a command to completion; returns its output, or throws with it */
const run = (/** @type {string} */ cmd, /** @type {string[]} */ argv, cwd = scratch) => {
  try {
    return execFileSync(cmd, argv, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: win, maxBuffer: 64 << 20 })
  } catch (e) {
    const err = /** @type {any} */ (e)
    throw new Error(`${cmd} ${argv.join(' ')} (in ${cwd}) exited ${err.status}:\n${err.stdout ?? ''}${err.stderr ?? ''}`)
  }
}

/** a long-running command (qatjs dev / qatjs preview): resolves with its URL once it prints one */
const serve = (/** @type {string[]} */ argv, cwd = app) =>
  /** @type {Promise<{ url: string, stop: () => void, output: () => string }>} */ (
    new Promise((ok, fail) => {
      const child = spawn('npx', argv, { cwd, env, shell: win, stdio: ['ignore', 'pipe', 'pipe'] })
      let out = ''
      const timer = setTimeout(() => (child.kill(), fail(new Error(`npx ${argv.join(' ')}: no URL in 30 s:\n${out}`))), 30_000)
      const read = (/** @type {Buffer} */ b) => {
        out += b
        const m = out.match(/(https?:\/\/localhost:\d+)/)
        if (m) clearTimeout(timer), ok({ url: m[1], stop: () => child.kill(), output: () => out })
      }
      child.stdout.on('data', read)
      child.stderr.on('data', read)
      child.on('exit', (code) => (clearTimeout(timer), fail(new Error(`npx ${argv.join(' ')} exited ${code}:\n${out}`))))
    })
  )

// the local Chrome, through the repository's playwright-core (the verifier's tool, not the app's)
const { chromium } = createRequire(join(repo, 'packages/toolchain/package.json'))('playwright-core')

/** opens `url` in Chrome: the home page renders and counts, the 404 route renders, no page errors */
async function smoke(/** @type {any} */ browser, /** @type {string} */ url, /** @type {string} */ what) {
  const page = await browser.newPage()
  /** @type {string[]} */
  const errors = []
  page.on('pageerror', (/** @type {Error} */ e) => errors.push(e.message))
  page.on('console', (/** @type {any} */ m) => m.type() === 'error' && errors.push(m.text()))
  try {
    const res = await page.goto(url + '/')
    check(res?.status() === 200, `${what}: GET / is 200`)
    check((await page.locator('h1').textContent({ timeout: 10_000 })) === 'my-app', `${what}: renders <h1>my-app</h1>`)
    await page.locator('button').click()
    await page.locator('button').click()
    check((await page.locator('button').textContent()) === 'Clicked 2 times', `${what}: the counter button counts (Clicked 2 times)`)
    await page.goto(url + '/missing')
    check((await page.locator('h1').textContent({ timeout: 10_000 })) === 'Not found', `${what}: /missing renders the 404 page`)
    check(errors.length === 0, `${what}: no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`)
  } finally {
    await page.close()
  }
}

const range = `^${version}`
let ok = true
try {
  // 1. npm create qatjs, from the local tarball
  const create = run('npm', ['exec', '--yes', ...npmOpts, ...[...packs.values()].map((p) => `--package=${p}`), '--', 'create-qatjs', 'my-app'])
  check(existsSync(join(app, 'package.json')) && /created in/.test(create), 'npm exec --package=<create-qatjs.tgz> -- create-qatjs my-app')
  for (const f of ['index.html', 'src/main.js', 'src/routes.js', 'src/pages/home.qx', 'AGENTS.md']) check(existsSync(join(app, f)), `created ${f}`)
  const pkg = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'))
  check(pkg.dependencies['@qatjs/core'] === range && pkg.dependencies['@qatjs/router'] === range && pkg.devDependencies['@qatjs/toolchain'] === range, `package.json depends on qat, @qatjs/router, @qatjs/toolchain ${range}`)

  // 2. point the app at the tarballs, then npm install
  const file = (/** @type {string} */ name) => `file:${packs.get(name)}`
  for (const field of ['dependencies', 'devDependencies'])
    for (const name of Object.keys(pkg[field] ?? {})) if (packs.has(name)) pkg[field][name] = file(name)
  pkg.overrides = Object.fromEntries([...packs.keys()].filter((n) => n !== 'create-qatjs').map((n) => [n, file(n)]))
  writeFileSync(join(app, 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
  const t = performance.now()
  run('npm', ['install', ...npmOpts], app)
  log(`npm install: ${((performance.now() - t) / 1000).toFixed(1)} s`)

  // 3. nothing from the workspace
  const lock = JSON.parse(readFileSync(join(app, 'package-lock.json'), 'utf8')).packages
  for (const [key, entry] of Object.entries(lock)) {
    const name = key.replace(/^.*node_modules\//, '')
    if (!key || !packs.has(name)) continue
    const dir = join(app, key)
    const real = realpathSync(dir)
    const installed = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    check(!lstatSync(dir).isSymbolicLink() && !inside(repo, real) && /^file:.*\.tgz$/.test(/** @type {any} */ (entry).resolved ?? '') && installed.version === version, `${key}: ${installed.version} from ${relative(app, /** @type {any} */ (entry).resolved?.replace(/^file:/, '') ?? '?')}, a copy outside the repository`)
  }

  // 4. the commands
  const checked = run('npx', ['qatjs', 'check'], app)
  check(true, `npx qatjs check: ${checked.trim().split('\n').at(-1)}`)
  const compressed = run('npx', ['qatjs', 'compress'], app)
  check(existsSync(join(app, 'dist/index.html')), `npx qatjs compress: ${compressed.trim().split('\n').find((l) => l.startsWith('qatjs compress')) ?? compressed.trim()}`)
  const assets = existsSync(join(app, 'dist/assets')) ? readdirSync(join(app, 'dist/assets')) : []
  check(assets.some((a) => /-[\w-]{8}\.js$/.test(a)), `dist/assets has hashed chunks (${assets.filter((a) => a.endsWith('.js')).length} .js)`)

  // 5. dev and preview in Chrome
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const devServer = await serve(['qatjs', 'dev', '--port', '0'])
    try {
      log(devServer.output().trim().split('\n')[0])
      const html = await (await fetch(devServer.url + '/')).text()
      check(html.includes('<div id="app">') && html.includes('importmap'), 'npx qatjs dev: / is index.html with an import map')
      await smoke(browser, devServer.url, 'qatjs dev')
    } finally {
      devServer.stop()
    }
    const previewServer = await serve(['qatjs', 'preview', '--port', '0'])
    try {
      log(previewServer.output().trim().split('\n')[0])
      await smoke(browser, previewServer.url, 'qatjs preview (dist/)')
    } finally {
      previewServer.stop()
    }
  } finally {
    await browser.close()
  }

  // 6. every other package in the same project: its exports, types and bins exist; the Node-side
  //    packages load; the runtime packages' types resolve in `qatjs check` (which must also report a
  //    name a package does not export, or the check proves nothing)
  const rest = [...packs.keys()].filter((n) => n !== 'create-qatjs' && !lock[`node_modules/${n}`])
  const t2 = performance.now()
  // (written into package.json with the same spec as its override: `npm install <spec>` would save
  // a relative path, which npm then calls a conflict with the override)
  for (const n of rest) pkg.dependencies[n] = file(n)
  writeFileSync(join(app, 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
  run('npm', ['install', ...npmOpts], app)
  log(`npm install ${rest.length} more: ${((performance.now() - t2) / 1000).toFixed(1)} s`)
  for (const name of [...packs.keys()].filter((n) => n !== 'create-qatjs')) {
    const dir = join(app, 'node_modules', name)
    const installed = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    /** @type {string[]} */
    const targets = []
    const walk = (/** @type {any} */ v) => (typeof v === 'string' ? targets.push(v) : v && typeof v === 'object' && Object.values(v).forEach(walk))
    walk(installed.exports ?? installed.main ?? []) // (@qatjs/toolchain has neither: it is its bin)
    for (const b of Object.values(typeof installed.bin === 'string' ? { [name]: installed.bin } : (installed.bin ?? {}))) targets.push(b)
    // (a pattern, `./schemas/*`: its folder)
    const missing = targets.filter((t) => !existsSync(join(dir, t.includes('*') ? t.slice(0, t.indexOf('*')) : t)))
    const bins = Object.values(installed.bin ?? {}).filter((b) => !win && !(lstatSync(join(dir, b)).mode & 0o111))
    check(!missing.length && !bins.length, `${name}: ${targets.length} export${installed.bin ? '/bin' : ''} targets present${missing.length ? `; missing ${missing.join(', ')}` : ''}${bins.length ? `; not executable ${bins.join(', ')}` : ''}`)
  }
  const loads = run('node', ['--input-type=module', '-e', `
    import { createRequire } from 'node:module'
    const out = []
    for (const s of ['@qatjs/compiler', '@qatjs/language', '@qatjs/eslint-plugin', '@qatjs/prettier-plugin', '@qatjs/federate/boot', '@qatjs/toolchain/src/init.js']) out.push(s + ': ' + Object.keys(await import(s)).length + ' exports')
    out.push('@qatjs/typescript-plugin: ' + typeof createRequire(import.meta.url)('@qatjs/typescript-plugin'))
    const { compile } = await import('@qatjs/compiler')
    out.push('compile(): ' + (compile('export default function A() { let n = state(0); return <b on:click={() => n++}>{n}</b> }', { filename: 'a.qx' }).code.includes('signal(') ? 'ok' : 'unexpected output'))
    console.log(out.join('\\n'))`], app)
  check(/compile\(\): ok/.test(loads), `Node-side packages load:\n         ${loads.trim().split('\n').join('\n         ')}`)
  const entries = {
    '@qatjs/core': ['signal', 'computed', 'effect', 'render'],
    '@qatjs/core/deep': ['raw'],
    '@qatjs/router': ['router', 'page', 'navigate'],
    '@qatjs/store': ['store'],
    '@qatjs/load': ['createLoad', 'pending'],
    '@qatjs/form': ['form'],
    '@qatjs/head': ['Head'],
    '@qatjs/vitals': ['vitals'],
    '@qatjs/federate': ['federate', 'remote'],
    '@qatjs/bridge-react': ['define', 'tagOf'],
    '@qatjs/bridge-react/island': ['island'],
    '@qatjs/bridge-angular/remote': ['adapter'],
  }
  // (a plain .ts module: a .qx file may not import secondary entry points, D21)
  const typesFile = join(app, 'src/release-types.ts')
  /** `qatjs check --json` → [exit code, diagnostics] (v1: `{ $schema, version, diagnostics }`; v0 was the array) */
  const diagnosticsOf = (/** @type {any} */ j) => (Array.isArray(j) ? j : j.diagnostics)
  const checkJSON = () => {
    try {
      return [0, diagnosticsOf(JSON.parse(run('npx', ['qatjs', 'check', '--json'], app) || '[]'))]
    } catch (e) {
      const text = String(/** @type {Error} */ (e).message)
      const at = text.indexOf('{\n  "$schema"')
      return [1, diagnosticsOf(JSON.parse((at >= 0 ? text.slice(at, text.lastIndexOf('}') + 1) : text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)) || '[]'))]
    }
  }
  writeFileSync(typesFile, Object.entries(entries).map(([s, names], i) => `import { ${names.map((n) => `${n} as _${i}_${n}`).join(', ')} } from '${s}'\nvoid [${names.map((n) => `_${i}_${n}`).join(', ')}]\n`).join(''))
  const [code, typed] = checkJSON()
  check(code === 0 && typed.length === 0, `the types of ${Object.keys(entries).length} entry points resolve in qatjs check (src/release-types.ts)${typed.length ? ': ' + typed.map((/** @type {any} */ d) => `${d.file}:${d.line} ${d.message}`).join(' | ') : ''}`)
  writeFileSync(typesFile, `import { notExported } from '@qatjs/router'\nvoid notExported\n`)
  const [badCode, bad] = checkJSON()
  check(badCode === 1 && bad.some((/** @type {any} */ d) => d.file === 'src/release-types.ts' && /notExported/.test(d.message)), 'qatjs check reports a name a package does not export (so the check above read the types)')
  rmSync(typesFile)

  // 7. a federation shell (`create-qatjs --shell`): qatjs compress inlines the boot from the installed
  //    @qatjs/federate, and the built shell renders
  const shellDir = join(scratch, 'my-shell')
  run('npm', ['exec', '--yes', ...npmOpts, ...[...packs.values()].map((p) => `--package=${p}`), '--', 'create-qatjs', 'my-shell', '--shell'])
  const shellPkg = JSON.parse(readFileSync(join(shellDir, 'package.json'), 'utf8'))
  check(shellPkg.dependencies['@qatjs/federate'] === range && existsSync(join(shellDir, 'qat.federate.js')), 'create-qatjs my-shell --shell: qat.federate.js and @qatjs/federate')
  for (const field of ['dependencies', 'devDependencies']) for (const name of Object.keys(shellPkg[field] ?? {})) if (packs.has(name)) shellPkg[field][name] = file(name)
  shellPkg.overrides = pkg.overrides
  writeFileSync(join(shellDir, 'package.json'), JSON.stringify(shellPkg, null, 2) + '\n')
  run('npm', ['install', ...npmOpts], shellDir)
  const shellOut = run('npx', ['qatjs', 'compress'], shellDir)
  const shellHTML = readFileSync(join(shellDir, 'dist/index.html'), 'utf8')
  check(/QatFederationError|__qat_shell_env|importmap/.test(shellHTML) && !/<script type="module" src="\/src\/main\.js">/.test(shellHTML), `the shell's dist/index.html has the federation boot inline (${shellOut.trim().split('\n').find((l) => l.startsWith('qatjs compress')) ?? ''})`)
  const browser2 = await chromium.launch({ channel: 'chrome' })
  const shellServer = await serve(['qatjs', 'preview', '--port', '0'], shellDir)
  try {
    const page = await browser2.newPage()
    /** @type {string[]} */
    const errors = []
    page.on('pageerror', (/** @type {Error} */ e) => errors.push(e.message))
    await page.goto(shellServer.url + '/')
    check((await page.locator('h1').textContent({ timeout: 10_000 })) === 'my-shell' && !errors.length, `the built shell renders <h1>my-shell</h1> with no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`)
  } finally {
    shellServer.stop()
    await browser2.close()
  }
} catch (e) {
  ok = false
  console.error(String(/** @type {Error} */ (e).stack ?? e))
}

if (!ok || failures.length) {
  console.log(`\nrelease-verify: FAILED (${failures.length} check${failures.length === 1 ? '' : 's'}${ok ? '' : ' and an error'})${failures.map((f) => '\n  - ' + f).join('')}\n  the app is kept in ${app}`)
  process.exit(1)
}
console.log(`\nrelease-verify: ${version} OK — ${packs.size} tarballs installed into a fresh project and run (${((performance.now() - t0) / 1000).toFixed(1)} s)`)
if (keep) console.log(`  the app is kept in ${app}`)
else rmSync(scratch, { recursive: true, force: true })
