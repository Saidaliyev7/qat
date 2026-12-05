// The `qat` command. Phase 2b: `check` (compiler + TypeScript), `dts`, `lsp`; the rest arrive in Phase 4.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { check, compile, renderDiagnostic, toJSON } from '@qatjs/compiler'
import { relativeURL } from './paths.js'
import { stamp } from '@qatjs/schemas'

const IGNORE = new Set(['node_modules', 'dist', '.git'])

function files(/** @type {string} */ dir, /** @type {any} */ out = [], components = false) {
  for (const name of readdirSync(dir)) {
    if (IGNORE.has(name) || name.startsWith('.')) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) files(p, out, components)
    else if (/\.qx(\.(ts|js))?$/.test(name) || (components && /\.(tsx|jsx)$/.test(name))) out.push(p)
  }
  return out
}

/** the app's plain modules (`.js`, `.mjs`, `.ts`: the route table, stores), for `check --no-types` */
function plainModules(/** @type {string} */ dir, /** @type {string[]} */ out = []) {
  for (const name of readdirSync(dir)) {
    if (IGNORE.has(name) || name.startsWith('.') || name === 'e2e' || name === 'test') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) plainModules(p, out)
    else if (/\.(m?js|ts)$/.test(name) && !/\.d\.ts$|\.qx\.[jt]s$|\.(test|spec)\.[jt]s$|\.config\.[jt]s$|^qat\.federate\.js$/.test(name)) out.push(p)
  }
  return out
}

function lintConfig(/** @type {string} */ dir, strict = process.argv.includes('--strict')) {
  /** @type {Record<string, 'off' | 'warn' | 'error'> | undefined} */ let lint
  try {
    lint = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).qat?.lint
  } catch {
    lint = undefined
  }
  // (--strict, 12 B3: what is a warning so that work can go on is an error — QX-SCENARIO-UNTRACKED)
  return strict ? { ...lint, 'scenario-untracked': /** @type {'error'} */ ('error') } : lint
}

const USAGE = `usage: qatjs <command>

  api [source] [--out src/api] [--header "Authorization: Bearer …"] [--validate]
          a typed client from an OpenAPI document (a file or a URL; OpenAPI 3.x, Swagger 2.0
          converted; JSON or YAML): one namespace per tag, one function per operation, fetch only.
          Recorded in package.json#qat.api = { source, out }: \`qatjs api\` alone regenerates. A token
          (--header, QAT_API_TOKEN) is used for the request and never written
          --validate   dev only: each response checked against its schema (QX-API-CONTRACT)
  i18n extract [dir] [--json] [--defaults]
          the keys @qatjs/core/i18n's t() uses in the app, written into every locales/<locale>.json that
          lacks them, valued TODO — in the source locale (index.html's lang) the call's default
          text, t('key', 'Default'); --defaults: a default that differs replaces the source message
  check [dir] [--json] [--no-types]
          diagnostics for every .qx file: syntax, macros, lints, component protocol, and TypeScript
          (on the tsconfig.json under dir, if any)
          --json       print { $schema, version, diagnostics: [{ file, line, col, code, severity, message, fix? }] }
          --strict     QX-SCENARIO-UNTRACKED is an error (a call a scenario cannot hold back)
          --strict-secrets  QX-SECRET-ESCAPES-UNCHECKED is an error (a secret where the compiler cannot follow it)
          --json=0     the bare diagnostics array of 0.9.0-rc.1 and before (deprecated: accepted
                       through 0.9.x, removed in 0.10.0; see packages/toolchain/upgrade-ledger.json)
          --no-types   skip TypeScript (no typescript install needed)
          --policy     the permissions audit instead (@qatjs/policy): per route and component, what
                       is used; the declared permissions nothing uses; the routes open to anyone
                       (Markdown; --json: the policy schema)
          --impact <ref> [--head <ref>]  what the change since <ref> reaches, both sides built:
                       per changed file its renderers, listeners, readers, importers, exposes; the
                       routes whose chunks or size changed; the pages whose links changed
                       (Markdown, a PR comment: .github/actions/impact; --json: { schema: 1 })
          --explore [--depth 5] [--walks 2000] [--seed 1] [--walk 10] [--only <file>] [--no-write]
                       the event orders that break each component's invariant() rules, explored in
                       happy-dom (Vitest and @qatjs/test installed): QX-INVARIANT-VIOLATED with the
                       minimized sequence, a test in tests/explore/ and a replay file beside it;
                       QX-INVARIANT-UNMODELED for a rule no event can change (--json: { schema: 1 });
                       the same seed explores the same way on any machine (--walk: a time cap, s)
          --api-drift  the OpenAPI source against the generated client: QX-API-DRIFT per changed
                       operation, with the components that call it (the only check that fetches)
          --unused     dead code across the app instead: unreachable components, unread stores
                       and signals, unheard events, unimported exposes, unmatched global CSS
          --suggest [--profile qat.profile.json]  what the graph (and a profile) say could be
                       cheaper: states nothing writes, components rarely seen, collection chains
                       left as written — each with its reason and a fix-it
  dts [dir] [--out dir]
          write <name>.qx.d.ts for every .qx file (next to it, or every declaration into --out)
  lsp     the .qx language server, on stdio (for editors)
  dev [dir] [--port 5173] [--proxy /api=http://localhost:3000] [--mode development] [--no-hmr]
      [--remote payments=http://localhost:5174] [--shell https://portal.example [--token t] [--no-open]] [--devtools]
          the dev server: per-file transforms, an import map over node_modules, HMR
          --devtools   the devtools drawer on every page (Alt+Shift+D): signals, explain, resources,
                       stores, loads, federation, routes (@qatjs/devtools-panel; also a browser extension)
          --remote     a federation shell: load that remote from another URL (dev only)
          --shell      a federation remote: open that (production) shell with this remote from here
          --count      count this machine's sessions into qat.profile.json: route visits and
                       transitions, components rendered and seen; counters only (git-ignored)
  compress [dir] [--out dist] [--mode production] [--sourcemap | --sourcemap hidden] [--analyze] [--full-core] [--pwa] [--audience <name>]
           [--base /shop/] [--lib] [--static [--site https://example.com]] [--no-cache] [--compare prev/report.json] [--fail-on size,deps,budget] [--sign key.pem] [--report]
          the production build (Rolldown): exact per-route chunk sets, chunks addressed by content
          through the import map, extracted CSS, preloads; the runtime core keeps only the units the
          app uses (--analyze: every route's set, the rule that placed each module, the units kept;
          --full-core: all of them). Incremental (node_modules/.qat/compress; --no-cache: a full
          build). Writes report.json (diffed with --compare, default the last build's; --fail-on
          sets the exit code) and proof.json (every file's hash; --sign: signed, ed25519)
          --pwa        a route-aware service worker, an offline page and app.webmanifest
          --profile qat.profile.json  the profile's proposals (prefetch, load when visible,
                       merge routes) added to report.json's decisions, proposed, not applied
          --report     a recording build: @qatjs/devtools' report() (snapshot + action log) works
                       in production; state and handlers named by program-graph id
          --devtools   the devtools drawer in the build (never in one without the flag)
          --audience <name>   dist/<name>/ without the pages whose page(p, { audience }) does not
                       name it (repeat it for several builds)
          --base       the path the app is served from (default: package.json#qat.base, else /);
                       ./ writes relative URLs
          --lib        a package of components: src/index → ESM, .d.ts and custom-elements.json
                       (the Custom Elements Manifest of its define() calls)
          --static     prerender every static route (every server route under the static adapter)
                       with its resume state, and sitemap.xml (--site, else package.json#qat.site);
                       the deploy target is package.json#qat.adapter: node (default), edge,
                       edge-cloudflare (+ forms without JavaScript; nodejs_compat), static
  replay <snapshot.json | bug.json> [dir] [--port 5173] [--no-open] [--to-test [--out file]]
          qatjs dev with the app restored to the snapshot (@qatjs/devtools: snapshot(), report()); a
          report's action log is replayed with its timing, paused on the first onError
          --to-test    replay headless and write a Playwright test of the same steps that asserts
                       the nodes the handlers' write sets reach (program graph); marked for review
  repro <bug.json> [dir] [--out tests/repro/<n>.test.ts]
          the same replay in the pure runtime (happy-dom, no browser): a Vitest test that asserts
          the signals' final values (sequence v1's expect)
  compare <prev/report.json> <next/report.json> [--markdown] [--fail-on size,deps,budget]
          the diff of two builds' report.json (--markdown: for a pull-request comment)
  preview [dir] [--port 4173] [--target edge]
          serve dist/ as it will be deployed (under the build's base)
          --target edge   the edge adapter's build (dist/server/fetch.mjs; edge or edge-cloudflare),
                       and the routes it leaves to the browser (QX-EDGE-NO-ALS: forms without
                       JavaScript, on edge; QX-EDGE-NO-EVAL: remote(…, { ssr: 'import' }))
  explain <file> [component] [--json]
          a component's reactive graph: each state, derived, load and prop, and what reads it
  graph [dir] [--route /checkout | --signal checkout.items | --component Cart] [--mermaid] [--json] [--from file]
          the program graph (dist/graph.json from compress, else .qat/graph.json from dev, else
          made from the source): a node's neighborhood as a table (--mermaid: a Mermaid graph,
          --json: the nodes and edges); without a focus, the counts
  budget [dir] [--endpoint <url | rows.ndjson>] [--window 28d] [--target LCP=2500,INP=200,CLS=0.1]
         [--fail-on build|field|both] [--json] [--out dist]
          per route, the build (initial JS from dist/graph.json and report.json, its page budget)
          beside the field (p75 LCP, INP, CLS of the @qatjs/vitals rows in the window); missing
          field data is — and never fails; --fail-on: exit 1 when a route is over. The endpoint
          and window default to package.json#qat.vitals = { endpoint, window } (the flags win);
          it must be the app's own (a path, a file or the site's origin): QX-VITALS-FOREIGN-ENDPOINT
  mcp     an MCP server on stdio for agents: check, compile, explain, migrate --audit, docs search
  env [dir] [--mode development] [--build] [--show] [--json]
          every variable, its value (secrets masked unless --show) and the file it came from
  upgrade [dir] [--from <version>] [--dry] [--json]
          the project moved to this toolchain's version: the ledger's codemods in order, editing
          only what they can prove (a qat/ui copy qat/ui shipped, a moved import, a renamed flag);
          the rest is left for review. Reports changed / needs review / unchanged
  add <component…> [--qx | --tsx] [--to src/ui] [--update | --force] | add --list
          qat/ui by copy: the component (.qx, or its .tsx twin), its theme CSS and what it builds
          on, into src/ui/; the theme once. A file you changed is kept; --update shows how it
          differs from qat/ui, --force replaces it. Prints each component's size (gzip): own (over
          what it builds on, the gate) and as the first component (all it copies)
  test [dir] [--watch] [--update]
          the app's tests in Vitest, no config: .qx/.tsx compiled for a test, @qatjs/test (render,
          toUpdate, toRunEffects, golden), happy-dom; --update accepts the golden snapshots as they render
  init [dir] [--shell | --remote <name> | --template admin|shop|docs] | init [dir] --agents
          a new app with no config file; --shell / --remote add qat.federate.js (federation);
          --agents writes AGENTS.md and CLAUDE.md (again) into an existing project
  federate [dir] [--out dist] [--mode production] [--sign key.pem]
          the federated build (qat.federate.js): exposes as entries, shared packages built once,
          and qat.json, the manifest other apps load
          --sign       sign qat.json with an ed25519 key (PEM; openssl genpkey -algorithm ed25519)
  federate check --shell <build> [--remote <build>]… [--running <build>] [--json] [--strict]
          before a deploy: does a remote's new build fit a shell's build, by what the shell uses
          of it (its qat.json's \`consumes\`) — exposes, each element's props and events against the
          new custom-elements.json, the runtime units against the shell's trimmed core. A build
          is its folder, its qat.json, or that file's URL; without --remote, every remote the
          shell names, where it is deployed. Each finding is compatible, incompatible or unknown
          (what the files cannot decide, with its place). Exit 1 when one is incompatible
          --running    the remote's build the shell runs now: what changed is read against it
                       (default: the contract the shell was built against)
          --strict     exit 1 for unknown too
          --json       { schema: 1, result, checks: [{ remote, shell, running, result, findings }] }
  verify <file.json> [--key public.pem]
          read a file Qat wrote (any version) against its schema (@qatjs/schemas), and its signature:
          by --key when given, else only that it matches the key it names; for dist/proof.json,
          also that every file of the build is the one it lists
  migrate <dir> --map [--json] | migrate <dir> --apply-map [--to qx]   (React: the state flow; Angular: the DI graph)
          before converting: the React app's state flow (Contexts, hook state, store slices, props
          passed down) and Qat-shaped proposals, Markdown with a Mermaid graph; --apply-map performs
          the safe ones, then converts
  migrate <dir> [--to tsx|qx] [--dry] [--json] [--write-package] | migrate <dir> --audit [--json]
          React → Qat in place, with the React → Qat dictionary; what it cannot convert is marked
          // TODO:qat with the original. The default target is standard .tsx (the smaller diff);
          --to qx goes all the way to .qx. --audit classifies each dependency instead;
          --write-package rewrites package.json from it (replaced packages out, Qat's in)
          --keep-unconverted   what still holds React stays React, mounted as islands: it runs today
          --ai                 each TODO:qat to the agent connected to qatjs mcp: a proposal as a diff,
                               applied when you say yes (--yes: without asking), then qatjs check
  migrate <dir> --config <webpack.config.js | vite.config.* | react-scripts> [--dry] [--json]
          the build config onto Qat's conventions (index.html, package.json#imports, .env, --proxy,
          qat.federate.js, …): each section mapped or marked manual; the file is removed only when
          every section mapped`

/**
 * The options each command takes: those with a value, those without, and `--sourcemap` whose
 * value (`hidden`) is optional. A flag is never mistaken for the directory, nor a directory for a
 * flag's value: `qatjs init --shell my-app` and `qatjs init my-app --shell` are the same. `inline`
 * lists the flags that also take a value written `--flag=value`, and the values they take
 * (`check --json=0`: the v0 array, for one minor version).
 */
const COMMANDS = {
  check: { values: ['--header', '--impact', '--head', '--depth', '--walk', '--walks', '--seed', '--only', '--profile'], flags: ['--json', '--no-types', '--unused', '--suggest', '--api-drift', '--policy', '--markdown', '--explore', '--no-write', '--strict', '--strict-secrets'], inline: { '--json': ['0', '1'] } },
  api: { values: ['--out', '--header'], flags: ['--validate'] },
  i18n: { values: [], flags: ['--json', '--defaults'] },
  dts: { values: ['--out'], flags: [] },
  lsp: { values: [], flags: ['--stdio', '--node-ipc', '--socket'] },
  dev: { values: ['--port', '--proxy', '--mode', '--remote', '--shell', '--token'], flags: ['--no-hmr', '--no-open', '--https', '--force', '--devtools', '--count'] },
  compress: { values: ['--profile', '--out', '--mode', '--audience', '--base', '--site', '--compare', '--fail-on', '--sign'], flags: ['--analyze', '--sourcemap', '--full-core', '--pwa', '--lib', '--static', '--no-cache', '--devtools', '--report'] },
  replay: { values: ['--port', '--out'], flags: ['--to-test', '--no-open'] },
  repro: { values: ['--out'], flags: [] },
  compare: { values: ['--fail-on'], flags: ['--markdown'] },
  federate: { values: ['--out', '--mode', '--sign', '--base', '--shell', '--remote', '--running'], flags: ['--analyze', '--full-core', '--json', '--strict'] },
  verify: { values: ['--key'], flags: [] },
  preview: { values: ['--out', '--port', '--target'], flags: [] },
  init: { values: ['--remote', '--template'], flags: ['--shell', '--agents'] },
  add: { values: ['--to'], flags: ['--qx', '--tsx', '--update', '--force', '--list'] },
  upgrade: { values: ['--from'], flags: ['--dry', '--json'] },
  migrate: { values: ['--to', '--config'], flags: ['--audit', '--json', '--dry', '--write-package', '--keep-unconverted', '--ai', '--yes', '--map', '--apply-map'] },
  env: { values: ['--mode'], flags: ['--show', '--json', '--build'] },
  explain: { values: [], flags: ['--json'] },
  graph: { values: ['--route', '--signal', '--component', '--from'], flags: ['--mermaid', '--json'] },
  budget: { values: ['--endpoint', '--window', '--target', '--fail-on', '--out'], flags: ['--json'] },
  mcp: { values: [], flags: [] },
  test: { values: [], flags: ['--watch', '--update'] },
}

/**
 * @param {string[]} args the arguments after `qat`
 * @returns {{ cmd: string, dir: string, flag(name: string): boolean, opt(name: string): string | undefined, all(name: string): string[], positional: string[], error: string | null }}
 */
export function parseArgs(args) {
  const [cmd = '', ...rest] = args
  const spec = /** @type {Record<string, { values: string[], flags: string[], inline?: Record<string, string[]> }>} */ (COMMANDS)[cmd]
  /** @type {Map<string, string[]>} */
  const values = new Map()
  const flags = new Set()
  const positional = []
  let error = null
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]
    const [name, inline] = a.startsWith('--') && a.includes('=') ? [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] : [a, null]
    if (!a.startsWith('--')) positional.push(a)
    else if (spec?.values.includes(name)) {
      const v = inline ?? rest[++i]
      if (v === undefined || (inline === null && v.startsWith('--'))) error ??= `${name} needs a value`
      else values.set(name, [...(values.get(name) ?? []), v])
    } else if (name === '--sourcemap' && spec?.flags.includes(name)) {
      flags.add(name)
      // an optional value: only `hidden`
      if (inline === 'hidden' || rest[i + 1] === 'hidden') values.set(name, ['hidden']), inline === null && i++
    } else if (spec?.flags.includes(name)) {
      flags.add(name)
      const allowed = spec.inline?.[name]
      if (allowed && inline !== null) {
        if (allowed.includes(inline)) values.set(name, [inline])
        else error ??= `${name}=${inline}: ${name} takes ${allowed.map((v) => `${name}=${v}`).join(' or ')}`
      }
    }
    else if (spec) error ??= `qatjs ${cmd}: unknown option ${a}`
  }
  const two = cmd === 'explain' || cmd === 'compare' || cmd === 'replay' || cmd === 'repro' || cmd === 'i18n'
  if (positional.length > 1 && cmd !== 'migrate' && cmd !== 'add' && !(two && positional.length === 2)) error ??= `qatjs ${cmd}: one directory, got ${positional.join(' ')}`
  if ((cmd === 'replay' || cmd === 'repro') && !positional.length) error ??= `qatjs ${cmd}: which file? qatjs ${cmd} <${cmd === 'replay' ? 'snapshot' : 'bug'}.json> [dir]`
  if (cmd === 'explain' && !positional.length) error ??= 'qatjs explain: which file? qatjs explain <file> [component]'
  if (cmd === 'compare' && positional.length !== 2) error ??= 'qatjs compare: two reports, qatjs compare <prev/report.json> <next/report.json>'
  const fail = values.get('--fail-on')?.at(-1)
  if (cmd === 'budget') {
    if (fail && !['build', 'field', 'both'].includes(fail)) error ??= `qatjs budget --fail-on: build, field or both, got ${fail}`
  } else if (fail && fail.split(',').some((x) => !['size', 'deps', 'budget'].includes(x.trim()))) error ??= `--fail-on: size, deps or budget (comma-separated), got ${fail}`
  return {
    cmd,
    // (`qatjs api <source>`: the source is a file or a URL; the app is the current directory)
    // (`qatjs add <components…>`: the names are positional; the project is the current directory)
    dir: resolve(cmd === 'api' || cmd === 'add' ? '.' : cmd === 'i18n' ? (positional[1] ?? '.') : (positional[0] ?? '.')),
    flag: (name) => flags.has(name),
    opt: (name) => values.get(name)?.at(-1),
    all: (name) => values.get(name) ?? [],
    positional,
    error,
  }
}

/**
 * What a federated build's qat.json says beyond its files (D311, D371): the build's id, its
 * elements' contract (custom-elements.json beside it) with the required props marked (`facts`),
 * and for a shell what it uses of its remotes (`consumes`) — what `qatjs federate check` compares.
 * `qatjs federate` wrote them and `qatjs compress` did not, so a shell built by its `build` script
 * checked as "unknown" for every remote (D375): both write them now.
 * @param {string} dir
 * @param {any} r the build's result
 * @returns {Promise<string>} the qat.json's path
 */
async function federationFacts(dir, r) {
  const { readFederation } = await import('./federation.js')
  const file = join(r.outDir, 'qat.json')
  // the remote's elements (B5): its define() calls, or the exposes a bridge defines, as the standard manifest
  const fed = /** @type {any} */ (await readFederation(dir))
  const { federationElements } = await import('./lib.js')
  const { compile } = await import('@qatjs/compiler')
  const elements = /** @type {any} */ (r).elements ?? (await federationElements(dir, fed, (f) => compile(readFileSync(f, 'utf8'), { filename: f })))
  const { writeFileSync, existsSync } = await import('node:fs')
  const contract = elements.modules.length ? JSON.stringify(elements, null, 2) + '\n' : null
  if (contract) {
    writeFileSync(join(r.outDir, 'custom-elements.json'), contract)
    console.log(`custom-elements.json → ${relative(process.cwd(), join(r.outDir, 'custom-elements.json'))} (${elements.modules.flatMap((/** @type {any} */ m) => m.declarations.map((/** @type {any} */ d) => '<' + d.tagName + '>')).join(', ')})`)
  }
  // (12 A2, D311: the build's id and its elements' contract, for a shell's @qatjs/federate/live)
  const versions = join(r.outDir, 'versions.json')
  if (existsSync(file)) {
    const { createHash } = await import('node:crypto')
    const m = JSON.parse(readFileSync(file, 'utf8'))
    if (existsSync(versions)) m.build = JSON.parse(readFileSync(versions, 'utf8')).current.id
    if (contract) m.contract = createHash('sha256').update(contract).digest('hex').slice(0, 12)
    // (D371, for `qatjs federate check`: a remote's contract marks its required props — `facts`
    // says so; a shell records what it uses of its remotes, and their contracts as it read them)
    const { FACTS, shellUses } = await import('./federation-check.js')
    if (contract) m.facts = FACTS
    if (Object.keys(fed.remotes ?? {}).length) m.consumes = await shellUses(dir, fed, r.outDir, (source, filename) => compile(source, { filename, ir: true }))
    writeFileSync(file, JSON.stringify(m, null, 2))
  }
  return file
}

/**
 * `qatjs <command> --help`: that command's own part of the usage — its lines, every form of it
 * (`migrate` has three) — and null for a name that is no command (the whole usage is then said).
 * @param {string} cmd
 * @returns {string | null}
 */
export function usageOf(cmd) {
  const lines = USAGE.split('\n')
  /** @type {string[]} */ const out = []
  let mine = false
  for (const l of lines.slice(2)) {
    // (a command's line starts two spaces in; what it says is indented under it)
    if (/^ {2}\S/.test(l)) mine = l.slice(2).split(/[\s[<]/)[0] === cmd
    if (mine) out.push(l)
  }
  return out.length ? `usage: qatjs ${cmd}\n\n${out.join('\n').replace(/\s+$/, '')}\n` : null
}

/**
 * @param {string[]} args
 * @returns {Promise<number>} the exit code
 */
export async function main(args) {
  // (`qatjs dev --help` said "unknown option --help": each command's own usage, exit 0 — D375)
  if (args.length > 1 && args.slice(1).some((x) => x === '--help' || x === '-h')) {
    const own = usageOf(args[0])
    console.log(own ?? USAGE)
    return own ? 0 : 1
  }
  const a = parseArgs(args)
  const { cmd, dir, opt, all } = a
  if (a.error) {
    console.error(a.error)
    return 2
  }
  // (the commands read flags through rest, as before)
  const rest = { includes: (/** @type {string} */ name) => a.flag(name) }
  if (cmd === 'compress') {
    const { compress } = await import('./compress.js')
    const sm = a.flag('--sourcemap') ? (opt('--sourcemap') === 'hidden' ? 'hidden' : true) : false
    const failOn = (opt('--fail-on') ?? '').split(',').map((x) => x.trim()).filter(Boolean)
    let failed = false
    // (--audience a --audience b: one build each, dist/a/ and dist/b/)
    for (const audience of all('--audience').length ? all('--audience') : [null]) {
      // (a build that stops says why, without the toolchain's stack: an import nothing resolves,
      // a stylesheet Sass rejects — 14 D)
      let r
      try {
        r = await compress({ root: dir, out: opt('--out') ?? 'dist', mode: opt('--mode') ?? 'production', sourcemap: sm, analyze: rest.includes('--analyze'), fullCore: a.flag('--full-core'), pwa: a.flag('--pwa'), audience, base: opt('--base'), lib: a.flag('--lib'), cache: !a.flag('--no-cache'), compare: opt('--compare') ? resolve(/** @type {string} */ (opt('--compare'))) : undefined, failOn, sign: opt('--sign') ? resolve(/** @type {string} */ (opt('--sign'))) : null, static: a.flag('--static'), site: opt('--site') ?? null, devtools: a.flag('--devtools'), report: a.flag('--report'), profile: opt('--profile') ? resolve(/** @type {string} */ (opt('--profile'))) : null })
      } catch (e) {
        const { CSSError } = await import('./css.js')
        if (!(e instanceof CSSError) && !/^qatjs compress:/.test(String(/** @type {any} */ (e)?.message))) throw e
        console.error(/** @type {any} */ (e).message)
        return 1
      }
      // (a federated app built by `qatjs compress`: its qat.json says what `qatjs federate`'s does, D375)
      if (existsSync(join(r.outDir, 'qat.json')) && existsSync(join(dir, 'qat.federate.js'))) await federationFacts(dir, r)
      failed ||= !!r.failed?.length
    }
    return failed ? 1 : 0
  }
  if (cmd === 'compare') {
    const { diffReports, failures, formatDiff } = await import('./bundle/report.js')
    const [prev, next] = a.positional.map((f) => JSON.parse(readFileSync(resolve(f), 'utf8')))
    const d = diffReports(prev, next)
    console.log(formatDiff(d, { markdown: a.flag('--markdown') }))
    const failed = failures(d, (opt('--fail-on') ?? '').split(',').map((x) => x.trim()).filter(Boolean))
    for (const f of failed) console.error(`--fail-on ${f}`)
    return failed.length ? 1 : 0
  }
  if (cmd === 'explain') {
    const { explainFile, formatExplain } = await import('./explain.js')
    const [file, component] = a.positional
    try {
      const graph = explainFile(file, { component })
      console.log(a.flag('--json') ? JSON.stringify(stamp('explain', graph), null, 2) : formatExplain(graph, file))
      return 0
    } catch (e) {
      console.error(/** @type {Error} */ (e).message)
      return 1
    }
  }
  if (cmd === 'graph') {
    const { loadGraph, neighborhood, formatMermaid, formatSummary, formatTable } = await import('./graph-cli.js')
    try {
      const { graph, source } = await loadGraph(dir, opt('--from'))
      const q = { route: opt('--route'), signal: opt('--signal'), component: opt('--component') }
      if (!q.route && !q.signal && !q.component) {
        console.log(a.flag('--json') ? JSON.stringify(graph.toJSON()) : formatSummary(graph, source))
        return 0
      }
      const n = neighborhood(graph, q)
      console.log(a.flag('--json') ? JSON.stringify({ $schema: 'https://qat.dev/schema/graph/v2.json', version: 2, nodes: n.nodes, edges: n.edges }, null, 2) : a.flag('--mermaid') ? formatMermaid(n, graph) : formatTable(n, graph))
      return 0
    } catch (e) {
      console.error(/** @type {Error} */ (e).message)
      return 1
    }
  }
  if (cmd === 'i18n') {
    // `qatjs i18n extract [dir]`: the keys the app's t() uses, into every locale that lacks them
    const [sub, at = '.'] = a.positional
    if (sub !== 'extract') {
      console.error('qatjs i18n: extract — qatjs i18n extract [dir]')
      return 2
    }
    const root = resolve(at)
    const { extract } = await import('./i18n.js')
    try {
      const r = extract(root, { files: files(root), compile: (src, file) => compile(src, { filename: file }), defaults: a.flag('--defaults') })
      if (a.flag('--json')) console.log(JSON.stringify(r, null, 2))
      else {
        for (const [l, keys] of Object.entries(r.added)) console.log(`locales/${l}.json: +${keys.length} (${keys.join(', ')})${l === r.source ? ', the default texts where written, else TODO' : ', valued TODO'}`)
        if (r.replaced.length) console.log(`locales/${r.source}.json: ${r.replaced.length} replaced by their default texts (${r.replaced.join(', ')})`)
        if (!Object.keys(r.added).length) console.log(`qatjs i18n extract: ${r.used.length} keys used, every locale has them`)
      }
      return 0
    } catch (e) {
      console.error(/** @type {Error} */ (e).message)
      return 1
    }
  }
  if (cmd === 'api') {
    const { api, sourceHeaders } = await import('./api.js')
    try {
      // (the program graph as the app is: the forms bound to the client, for QX-FORM-SCHEMA-DRIFT)
      const graph = existsSync(join(dir, 'src')) ? await freshGraph(dir).catch(() => null) : null
      const r = await api({ root: dir, source: a.positional[0], out: opt('--out'), headers: sourceHeaders(all('--header')), validate: a.flag('--validate') || undefined, graph: graph && { nodes: graph.nodes, edges: graph.edges } })
      for (const w of r.warnings) console.warn(w)
      for (const d of r.drift) console.warn(`${d.file}:${d.line}:${d.col} ${d.severity} ${d.code} ${d.message}`)
      console.log(`qatjs api: ${r.operations} operations → ${relativeURL(dir, r.out)}/ (sha256 ${r.hash.slice(0, 12)})`)
      return 0
    } catch (e) {
      console.error(/** @type {Error} */ (e).message)
      return 1
    }
  }
  if (cmd === 'budget') {
    const { runBudget } = await import('./budget.js')
    return runBudget({ root: dir, out: opt('--out'), endpoint: opt('--endpoint'), window: opt('--window'), targets: opt('--target'), failOn: /** @type {any} */ (opt('--fail-on') ?? null), json: a.flag('--json') })
  }
  if (cmd === 'replay' || cmd === 'repro') {
    const [file, root = '.'] = a.positional
    const { replayCommand, reproCommand } = await import('./replay.js')
    try {
      if (cmd === 'repro') return await reproCommand(resolve(file), resolve(root), { out: opt('--out') })
      return await replayCommand(resolve(file), resolve(root), { port: Number(opt('--port') ?? 5173), toTest: a.flag('--to-test'), out: opt('--out'), open: !a.flag('--no-open') && !process.env.QAT_NO_OPEN })
    } catch (e) {
      console.error(/** @type {Error} */ (e).message)
      return 1
    }
  }
  if (cmd === 'mcp') {
    const { serveMCP } = await import('./mcp.js')
    const server = await serveMCP({ root: process.cwd() })
    // (until the client disconnects — then a clean exit: a promise that never settled left Node to
    // end the process itself, with code 13 and a warning on stderr at every ordinary shutdown)
    await server.closed
    server.close()
    return 0
  }
  if (cmd === 'env') {
    const { printEnv } = await import('./env.js')
    printEnv(dir, { mode: opt('--mode') ?? (a.flag('--build') ? 'production' : 'development'), build: a.flag('--build'), show: a.flag('--show'), json: a.flag('--json') })
    return 0
  }
  if (cmd === 'upgrade') {
    const { formatUpgrade, upgrade } = await import('./upgrade/index.js')
    try {
      const r = upgrade(dir, { from: opt('--from'), dry: a.flag('--dry') })
      console.log(a.flag('--json') ? JSON.stringify(r, null, 2) : formatUpgrade(r))
    } catch (e) {
      console.error(/** @type {Error} */ (e).message)
      return 1
    }
    return 0
  }
  if (cmd === 'add') {
    const { add, list } = await import('./add.js')
    const surface = a.flag('--tsx') ? 'tsx' : a.flag('--qx') ? 'qx' : undefined
    if (a.flag('--list') || !a.positional.length) return await list(dir, { surface }), 0
    try {
      await add(dir, a.positional, { surface, to: opt('--to'), update: a.flag('--update'), force: a.flag('--force') })
    } catch (e) {
      console.error(/** @type {Error} */ (e).message)
      return 1
    }
    return 0
  }
  if (cmd === 'test') {
    const { runTests } = await import('./test.js')
    return runTests(dir, { watch: a.flag('--watch'), update: a.flag('--update') })
  }
  if (cmd === 'init') {
    const { init } = await import('./init.js')
    await init(dir, { shell: rest.includes('--shell'), remote: opt('--remote') ?? null, agents: rest.includes('--agents'), template: opt('--template') ?? null })
    return 0
  }
  // (`qatjs federate check`, D371: an app in a folder named `check` is built as `qatjs federate ./check`)
  if (cmd === 'federate' && args[1] === 'check') {
    const { fits, formatFits } = await import('./federation-check.js')
    if (!opt('--shell')) {
      console.error('qatjs federate check: which shell? qatjs federate check --shell <its build, its qat.json or that URL> [--remote <the new build>]')
      return 2
    }
    let r
    try {
      r = await fits({ shell: /** @type {string} */ (opt('--shell')), remotes: all('--remote'), running: opt('--running') ?? null })
    } catch (e) {
      // (a build that cannot be read is not a verdict: 2, as a wrong option is)
      console.error(/** @type {Error} */ (e).message)
      return 2
    }
    console.log(a.flag('--json') ? JSON.stringify(r, null, 2) : formatFits(r))
    if (r.result === 'unknown' && !a.flag('--json')) console.error(a.flag('--strict') ? 'qatjs federate check --strict: unknown fails' : 'qatjs federate check: not everything could be decided (--strict makes that fail)')
    return r.result === 'incompatible' || (r.result === 'unknown' && a.flag('--strict')) ? 1 : 0
  }
  if (cmd === 'federate') {
    // the federated build: compress with qat.federate.js (exposes, shared packages, qat.json)
    const { readFederation } = await import('./federation.js')
    if (!(await readFederation(dir))) {
      console.error(`qatjs federate: no qat.federate.js in ${dir}`)
      return 1
    }
    const { compress } = await import('./compress.js')
    const r = await compress({ root: dir, out: opt('--out') ?? 'dist', mode: opt('--mode') ?? 'production', analyze: rest.includes('--analyze'), fullCore: a.flag('--full-core'), base: opt('--base') })
    const file = await federationFacts(dir, r)
    if (opt('--sign')) {
      const { sign } = await import('./sign.js')
      const { writeFileSync } = await import('node:fs')
      const signed = sign(JSON.parse(readFileSync(file, 'utf8')), resolve(/** @type {string} */ (opt('--sign'))))
      writeFileSync(file, JSON.stringify(signed, null, 2))
      console.log(`qat.json → ${relative(process.cwd(), file)} (signed by ${signed.signature.key})`)
    } else console.log(`qat.json → ${relative(process.cwd(), file)}`)
    return 0
  }
  if (cmd === 'verify') return verifyCommand(dir, opt('--key'))
  if (cmd === 'preview') {
    const { preview } = await import('./preview.js')
    await preview({ root: dir, out: opt('--out') ?? 'dist', port: Number(opt('--port') ?? 4173), target: /** @type {any} */ (opt('--target')) })
    return new Promise(() => {})
  }
  if (cmd === 'dev') {
    const { dev } = await import('./dev.js')
    const remotes = Object.fromEntries(all('--remote').map((/** @type {any} */ r) => r.split(/=(.*)/).slice(0, 2)))
    const s = await dev({ root: dir, port: Number(opt('--port') ?? 5173), proxy: all('--proxy'), mode: opt('--mode') ?? 'development', hmr: !rest.includes('--no-hmr'), remotes, shell: opt('--shell'), token: opt('--token'), https: rest.includes('--https'), force: rest.includes('--force'), devtools: rest.includes('--devtools'), count: rest.includes('--count') })
    if (s.shellURL && !rest.includes('--no-open') && !process.env.QAT_NO_OPEN) {
      const { spawn } = await import('node:child_process')
      spawn(process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open', [s.shellURL], { stdio: 'ignore', detached: true }).unref()
    }
    return new Promise(() => {})
  }
  if (cmd === 'check' && opt('--impact')) {
    // what a change reaches, for review (9c B4): Markdown, or { schema: 1 } with --json
    const { impact, markdown } = await import('./impact.js')
    try {
      const r = await impact(dir, /** @type {string} */ (opt('--impact')), { head: opt('--head') ?? null, log: (s) => console.error(s) })
      console.log(a.flag('--json') ? JSON.stringify(r, null, 2) : markdown(r))
      return 0
    } catch (e) {
      console.error(String(/** @type {Error} */ (e).message))
      return 1
    }
  }
  if (cmd === 'check' && a.flag('--explore')) {
    // the event orders that break the app's invariant() rules (9c B6): diagnostics, generated tests, replay files
    const { exploreApp, printExplore } = await import('./explore.js')
    try {
      const num = (/** @type {string} */ k) => (opt(k) ? Number(opt(k)) : undefined)
      const r = await exploreApp(dir, { depth: num('--depth'), walk: opt('--walk') ? Number(opt('--walk')) * 1000 : undefined, walks: num('--walks'), seed: num('--seed'), only: opt('--only') ?? null, write: !a.flag('--no-write') })
      console.log(a.flag('--json') ? JSON.stringify(r, null, 2) : printExplore(r))
      return r.diagnostics.some((/** @type {any} */ d) => d.severity === 'error') ? 1 : 0
    } catch (e) {
      console.error(String(/** @type {Error} */ (e).message))
      return 1
    }
  }
  if (cmd === 'check') return checkCommand(dir, rest, opt('--json'), all('--header'), opt('--profile'))
  if (cmd === 'dts') {
    const { emitDeclarations } = await import('@qatjs/language')
    const out = opt('--out') ? resolve(/** @type {string} */ (opt('--out'))) : undefined
    const written = emitDeclarations(dir, out)
    for (const f of written) console.log(f)
    console.log(`${written.length} declaration files`)
    return 0
  }
  if (cmd === 'migrate' && opt('--config')) {
    // the build config (webpack, Vite, or CRA's: react-scripts) onto Qat's conventions
    const { formatConfigReport, migrateConfig } = await import('./migrate-config.js')
    try {
      const r = await migrateConfig(dir, { config: /** @type {string} */ (opt('--config')), dry: a.flag('--dry') })
      console.log(a.flag('--json') ? JSON.stringify(r, null, 2) : formatConfigReport(r))
      return 0
    } catch (e) {
      console.error(/** @type {Error} */ (e).message)
      return 1
    }
  }
  if (cmd === 'migrate' && (a.flag('--map') || a.flag('--apply-map')) && (await import('./migrate-angular/cli.js')).isAngular(dir)) {
    // an Angular app's DI graph and its proposals (Phase 10 B2); --apply-map: the conversion, which makes the safe ones
    const { mapAngular, mapAngularJSON, mapAngularMarkdown } = await import('./migrate-angular/map.js')
    const map = mapAngular(dir)
    if (a.flag('--map')) {
      console.log(a.flag('--json') ? JSON.stringify(mapAngularJSON(map), null, 2) : mapAngularMarkdown(map))
      return 0
    }
    const safe = map.proposals.filter((p) => p.safe).map((p) => p.id)
    console.log(`qatjs migrate --apply-map: ${safe.length} safe proposal${safe.length === 1 ? '' : 's'}, made by the conversion${safe.length ? ` (${safe.join(', ')})` : ''}`)
  } else if (cmd === 'migrate' && (a.flag('--map') || a.flag('--apply-map'))) {
    // the React app's state flow and the Qat-shaped proposals (9c B5); --apply-map: the safe ones, then the conversion
    const { applyMap, mapJSON, mapMarkdown, mapProject } = await import('./migrate-map.js')
    const map = mapProject(dir)
    if (a.flag('--map')) {
      console.log(a.flag('--json') ? JSON.stringify(mapJSON(map), null, 2) : mapMarkdown(map))
      return 0
    }
    const done = applyMap(map)
    console.log(`qatjs migrate --apply-map: ${done.applied.length} safe proposal${done.applied.length === 1 ? '' : 's'} applied${done.applied.length ? ` (${done.applied.join(', ')})` : ''}${done.created.length ? `; ${done.created.join(', ')} created` : ''}`)
  }
  if (cmd === 'migrate') {
    const { migrate } = await import('./migrate.js')
    const to = opt('--to') ?? 'tsx'
    if (to !== 'tsx' && to !== 'qx') return console.error(`qatjs migrate: --to tsx or --to qx (got ${to})`), 1
    return migrate(dir, { to, audit: rest.includes('--audit'), json: rest.includes('--json'), dry: rest.includes('--dry'), writePackage: rest.includes('--write-package'), keepUnconverted: rest.includes('--keep-unconverted'), ai: rest.includes('--ai'), yes: rest.includes('--yes') })
  }
  if (cmd === 'lsp') {
    if (!process.argv.some((a) => a.startsWith('--stdio') || a.startsWith('--node-ipc') || a.startsWith('--socket'))) process.argv.push('--stdio')
    await import('@qatjs/language/server')
    return new Promise(() => {}) // runs until the editor disconnects
  }
  console.log(USAGE)
  return cmd ? 1 : 0
}

/** `qatjs verify <file> [--key pub.pem]`: its schema (any version, @qatjs/schemas), then its signature */
async function verifyCommand(/** @type {string} */ file, /** @type {string | undefined} */ key) {
  const { readManifest, identify } = await import('@qatjs/schemas')
  const { verify } = await import('./sign.js')
  const name = relative(process.cwd(), file)
  let json
  /** @type {any} */ let id
  try {
    json = JSON.parse(readFileSync(file, 'utf8'))
    id = identify(json)
    readManifest(json)
    console.log(`${name}: ${id.name} v${id.version}, valid`)
  } catch (e) {
    console.error(`${name}: ${/** @type {Error} */ (e).message}`)
    return 1
  }
  if (id.name === 'proof') {
    // a build's proof: every file it lists, as it lists it (and the signature, below)
    const { verifyProof } = await import('./bundle/proof.js')
    const p = verifyProof(file)
    const files = p.problems.filter((x) => !x.startsWith('signature:'))
    for (const x of files) console.error(`${name}: ${x}`)
    if (files.length) return 1
    console.log(`${name}: all ${Object.keys(json.files ?? {}).length} files match`)
  }
  if (!json.signature && !key) return 0
  const r = verify(json, key ? resolve(key) : undefined)
  if (!r.valid) return console.error(`${name}: signature: ${r.reason}`), 1
  console.log(`${name}: signed by ${r.key}${key ? ' (the key given)' : ' — no --key given: the file matches the key it names, which is not trust'}`)
  return 0
}

/**
 * `qatjs check`. `--json` prints the versioned envelope (check v1, D176); `--json=0` prints the bare
 * array of v0, deprecated: accepted for one minor version (the upgrade ledger's first entry).
 */
/** the program graph made from the files as they are now (not a build's or dev's, which may be older) */
async function freshGraph(/** @type {string} */ dir) {
  const { buildGraph } = await import('./program-graph.js')
  const { readGraph } = await import('@qatjs/graph')
  return readGraph((await buildGraph(dir)).text())
}

async function checkCommand(/** @type {string} */ dir, /** @type {any} */ rest, /** @type {string | undefined} */ jsonVersion, /** @type {string[]} */ headerFlags = [], /** @type {string | undefined} */ profileArg = undefined) {
  const json = rest.includes('--json')
  const legacy = jsonVersion === '0'
  // --unused: dead code across the app, reported (D140)
  // --suggest (10b B4, D289): what the profile and the graph say could be cheaper, with fix-its
  if (rest.includes('--suggest')) {
    const { suggest } = await import('./profile.js')
    const prof = profileArg ?? (existsSync(join(dir, 'qat.profile.json')) ? join(dir, 'qat.profile.json') : null)
    const r = suggest(dir, prof ? resolve(prof) : null)
    console.log(json ? JSON.stringify(r, null, 2) : r.map((x) => `${x.kind.padEnd(13)} ${x.target}  ${x.reason}${x.fix ? `\n${''.padEnd(14)}fix: ${x.fix}` : ''}`).join('\n') || 'qatjs check --suggest: nothing to suggest')
    return 0
  }
  if (rest.includes('--unused')) {
    const { findUnused, formatUnused } = await import('./unused.js')
    const r = findUnused(dir)
    console.log(json ? JSON.stringify(stamp('unused', r), null, 2) : formatUnused(r))
    return 0
  }
  // (--json=0 is the diagnostics array only: --unused keeps its envelope, its v0 was never an array)
  if (legacy) console.error('qatjs check --json=0: the v0 array is deprecated and removed in 0.10.0; read { $schema, version, diagnostics } from --json (packages/toolchain/upgrade-ledger.json: check-json-envelope)')
  let diagnostics
  let count
  // import.meta.env is typed from the .env files as they are now (env.d.ts, as qatjs dev writes it)
  // (and the names are checked: a private one in client code is QX-ENV-PRIVATE, as in dev and compress)
  const { loadEnv, writeEnvTypes } = await import('./env.js')
  const env = existsSync(join(dir, 'package.json')) ? loadEnv(dir, 'development', { command: 'serve' }) : undefined
  if (env) writeEnvTypes(dir, env)
  // (and import.meta.glob from the files its patterns match now: glob.d.ts, when the app has one)
  if (env) await (await import('./glob.js')).writeGlobTypes(dir)
  // (and a shell's remotes' elements, from their custom-elements.json: remotes.d.ts, B3)
  if (env) await (await import('./federation.js')).writeRemoteTypes(dir).catch(() => null)
  // (a page's mode as compress builds it: its literal `mode`, else QAT_MODE, else client)
  const mode = (await import('./server-build.js')).defaultMode()
  // policy.json (@qatjs/policy): can() typed (policy.d.ts) and its names checked (QX-POLICY-UNKNOWN)
  const { loadPolicy, writePolicyTypes } = await import('./policy.js')
  const policy = loadPolicy(dir)
  if (policy) writePolicyTypes(dir, policy)
  // locales/ (@qatjs/core/i18n): t() typed (i18n.d.ts) and its keys checked in every locale
  const { i18nKeys, writeI18nTypes } = await import('./i18n.js')
  const i18n = i18nKeys(dir)
  if (i18n) writeI18nTypes(dir)
  // --policy: the audit instead — per route and component, the permissions used; the unused; the open routes
  if (rest.includes('--policy')) {
    if (!policy) {
      console.error('qatjs check --policy: no policy.json (and no OpenAPI scopes from qatjs api)')
      return 1
    }
    const { audit, formatAudit } = await import('./policy.js')
    const g = await freshGraph(dir)
    const a = audit({ nodes: g.nodes, edges: g.edges }, policy)
    console.log(json ? JSON.stringify(stamp('policy', a), null, 2) : formatAudit(a))
    return 0
  }
  if (rest.includes('--no-types')) {
    /** @type {Record<string, any>} */
    const sources = {}
    // (keys with `/`: check() resolves `./x.qx` imports between them)
    for (const f of files(dir)) sources[relativeURL(dir, f)] = readFileSync(f, 'utf8')
    /** @type {Record<string, string>} */
    const modules = {}
    for (const f of plainModules(dir)) modules[relativeURL(dir, f)] = readFileSync(f, 'utf8')
    const html = join(dir, 'index.html')
    const entries = existsSync(html) ? [...readFileSync(html, 'utf8').matchAll(/<script\b[^>]*\bsrc=["']\/?([^"':]+)["']/g)].map((m) => m[1]) : []
    // (the stylesheet checks as checkAll runs them: they need no TypeScript, 14 D)
    const { externalStylesheets, projectStyles } = await import('@qatjs/language/styles')
    const styles = existsSync(html) && !externalStylesheets(dir).length ? await projectStyles(dir, sources) : undefined
    diagnostics = check(sources, { lint: lintConfig(dir), styles, modules, env: env?.names, entries, mode, policy: policy?.names, i18n, strictSecrets: rest.includes('--strict-secrets') })
    count = Object.keys(sources).length
  } else {
    const { checkAll } = await import('@qatjs/language')
    diagnostics = await checkAll(dir, { lint: lintConfig(dir), env: env?.names, mode, policy: policy?.names, i18n, strictSecrets: rest.includes('--strict-secrets') })
    // (the .tsx and .jsx it type-checks too: a migrated app said "0 files, 27 errors", 14 D M3)
    count = files(dir, [], true).length
  }
  // a federation shell: what its remotes expect from it
  const { checkFederationEnv } = await import('./federation.js')
  diagnostics = [...diagnostics, ...(await checkFederationEnv(dir))]
  // a vault store's page: a strict policy, no inline handlers, SRI (QX-VAULT-NO-CSP, 13.2)
  diagnostics = [...diagnostics, .../** @type {any[]} */ (await (await import('./secrets.js')).checkVaultPage(dir))]
  // package.json#qat.vitals: the endpoint is the app's own (QX-VITALS-FOREIGN-ENDPOINT, D207)
  const { checkVitals } = await import('./budget.js')
  diagnostics = [...diagnostics, .../** @type {any[]} */ (checkVitals(dir))]
  // a package the app imports (as compiled) that package.json does not list (QX-DEP-MISSING, 14 D Q3)
  {
    const { undeclaredImports } = await import('./deps.js')
    const { modules } = await import('./unused.js')
    diagnostics = [...diagnostics, ...undeclaredImports(dir, modules(join(dir, 'src')))]
  }
  // locales/: a message `qatjs i18n extract` left as TODO (QX-I18N-UNTRANSLATED, 14 D Q14)
  diagnostics = [...diagnostics, ...(await import('./i18n.js')).checkUntranslated(dir, lintConfig(dir))]
  // and a message ICU cannot read, or a file of locales/ that is not named as a locale is (D356)
  diagnostics = [...diagnostics, ...(await import('./i18n.js')).checkMessages(dir)]
  // a component file whose extension is in capitals is not compiled (QX-FILE-CASE, D358)
  diagnostics = [...diagnostics, ...(await import('./check-names.js')).checkFileCase(dir)]
  // a @qatjs/* package installed twice where the app and the toolchain find it (QX-INSTALL-DUPLICATE, D373)
  diagnostics = [...diagnostics, ...(await import('./singletons.js')).checkInstall(dir)]
  // forms bound to a generated client's operations (package.json#qat.api): a field the operation's
  // body does not have (QX-FORM-UNKNOWN-FIELD), from the program graph
  if (existsSync(join(dir, 'package.json')) && JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).qat?.api) {
    const { unknownFields } = await import('./api.js')
    const graph = await freshGraph(dir)
    diagnostics = [...diagnostics, .../** @type {any[]} */ (unknownFields({ nodes: graph.nodes, edges: graph.edges }))]
  }
  // --api-drift: the OpenAPI source (package.json#qat.api) against the generated client; the
  // callers from the program graph (no network without the flag)
  if (rest.includes('--api-drift')) {
    const { apiDrift, sourceHeaders } = await import('./api.js')
    try {
      const graph = await freshGraph(dir)
      const r = await apiDrift({ root: dir, headers: sourceHeaders(headerFlags), graph: { nodes: graph.nodes, edges: graph.edges } })
      if (!r.configured) console.error('qatjs check --api-drift: no package.json#qat.api (run qatjs api <source> first)')
      diagnostics = [...diagnostics, .../** @type {any[]} */ (r.diagnostics)]
    } catch (e) {
      diagnostics = [...diagnostics, /** @type {any} */ ({ file: 'package.json', line: 1, col: 1, code: 'QX-API-DRIFT', severity: 'error', message: `the API source could not be read: ${/** @type {Error} */ (e).message}` })]
    }
  }
  if (json) console.log(JSON.stringify(legacy ? diagnostics.map(toJSON) : stamp('check', diagnostics.map(toJSON)), null, 2))
  else {
    // (the templates' two lines, B6: the code and its sentence, then → the fix-its; a TypeScript diagnostic as it is)
    for (const d of diagnostics) console.log(`${d.file}:${d.line}:${d.col} ${d.severity} ${/^QX-/.test(d.code) ? renderDiagnostic(d).replace('\n', '\n  ') : `${d.code} ${d.message}`}`)
    const errors = diagnostics.filter((d) => d.severity === 'error').length
    const infos = diagnostics.filter((d) => d.severity === 'info').length
    console.log(`${count} files, ${errors} errors, ${diagnostics.length - errors - infos} warnings${infos ? `, ${infos} info` : ''}`)
  }
  return diagnostics.some((d) => d.severity === 'error') ? 1 : 0
}
