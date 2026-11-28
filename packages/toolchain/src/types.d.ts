// Types of the toolchain's public functions (the sources are JavaScript checked by TypeScript:
// checkJs, strict). Imported from JSDoc: /** @param {import('./types').DevOptions} [options] */
export type Log = ((line: string) => void) | null

export interface DevOptions {
  root?: string
  port?: number
  /** `--proxy /api=http://localhost:3000`, or { path, target } */
  proxy?: (string | { path: string; target: string })[]
  hmr?: boolean
  mode?: string
  /** `--remote payments=http://localhost:5174` */
  remotes?: Record<string, string>
  /** `--shell https://portal.example` (a federation remote) */
  shell?: string | null
  token?: string | null
  /** `--https`: HTTP/2 over TLS (HTTP/1.1 for the HMR socket); a certificate, or one made with openssl */
  https?: boolean | { key: string | Buffer; cert: string | Buffer }
  /** `--force`: drop the compiled components kept from earlier runs (node_modules/.qat/transform) */
  force?: boolean
  /**
   * `qatjs replay <file>` (Phase 8 §6.3): every page starts restored to `start` (`snapshot` v1), and
   * plays `sequence` (a report's action log, `sequence` v1) unless `play` is false
   */
  replay?: { start?: unknown; sequence?: unknown; play?: boolean } | null
  /** `--devtools`: the devtools drawer on every page (@qatjs/devtools-panel) */
  devtools?: boolean
  /** `--count` (10b B4, D289): this session's route, component and signal counters, added to qat.profile.json */
  count?: boolean
  log?: Log
}
export interface DevServer {
  url: string
  port: number
  ready: number
  shellURL: string | null
  server: import('node:http').Server
  send(msg: unknown): void
  /** the program graph dev keeps (.qat/graph.json, program-graph.js) */
  graph: { builder: any; file: string; update(file: string, graph: unknown): void; flush(): void }
  close(): Promise<unknown>
}

export interface CompressOptions {
  /** `--profile <file>` (10b B4, D289): a local build profile (profile/v1, `qatjs dev --count`); its decisions go into report.json */
  profile?: string | null
  root?: string
  out?: string
  mode?: string
  sourcemap?: boolean | 'hidden'
  analyze?: boolean
  /** a service worker (route-aware precache, offline page), app.webmanifest, offline.html */
  /** `--devtools`: the devtools drawer in the build (assets/qat-devtools/); never without it */
  devtools?: boolean
  pwa?: boolean
  /** `--static`: prerender every static route (every server route too under the static adapter) and write sitemap.xml */
  static?: boolean
  /** `--site`: the site's base URL for sitemap.xml (else package.json#qat.site) */
  site?: string | null
  /** keep the whole runtime core (no core trimming) */
  fullCore?: boolean
  /** read the incremental cache (node_modules/.qat/compress); false: a full build (--no-cache) */
  cache?: boolean
  /** the report.json to diff with (default: the last build's); false: none */
  compare?: string | false
  /** what makes `failed` non-empty (the CLI's exit code): a route grew, a new dependency, a route over budget */
  failOn?: ('size' | 'deps' | 'budget')[] | string[]
  /** an ed25519 private key (PEM text or file) that signs proof.json */
  sign?: string | null
  /**
   * `--report`: a recording build (Phase 8 §6.3) — the compiler names state, handlers and bound
   * nodes by graph id through `@qatjs/devtools/hot`, so `report()` (snapshot + the action log) works
   * in production. The app must depend on @qatjs/devtools.
   */
  report?: boolean
  /** `--audience <name>`: build into `<out>/<name>/` without the pages whose `audience` does not name it */
  audience?: string | null
  /** the path the app is served from: '/shop/', or './' for relative URLs (default: package.json#qat.base, else '/') */
  base?: string
  /** a library: src/index → ESM, .d.ts and custom-elements.json (no index.html) */
  lib?: boolean
  log?: Log
}
export interface ChunkRow {
  file: string
  entry: boolean
  route: string | null
  gzip: number
  css: string | null
  packages: string[]
  imports: string[]
}
export interface CompressResult {
  chunks: ChunkRow[]
  initial: number
  /** the frameworks bridged components bring (Phase 10 B1): each one's runtime gzip, its components and routes, the routes only bridged */
  bridges?: { framework: string; runtime: number; components: string[]; routes: string[]; only: string[] }[]
  ms: number
  outDir: string
  /** each route's initial JavaScript (gzip) and its budget (D133) */
  routes?: { path: string; gzip: number; budget: number | null; files: string[] }[]
  /** --pwa: what sw.js precaches, how many routes it knows, its size */
  pwa?: { precache: string[]; routes: number; bytes: number; gzip: number }
  /** core trimming: the units kept and removed, the delegated event types, what the app `uses`, the core's gzip size trimmed and full (`note`: why it was not trimmed) */
  core?: { units: string[]; removed: string[]; events: string[] | null; uses: string[]; gzip: number; full: number; note: string | null } | null
  /** dist/report.json as written (bundle/report.js) */
  report?: any
  /** the diff with the previous report, when there was one */
  diff?: any
  /** the --fail-on conditions met */
  failed?: string[]
  /** dist/proof.json as written */
  proof?: any
  /** the program graph (dist/graph.json): its counts, each route's slice file (dist/graph/…), the main-thread time spent on it (`ms`), the worker's time joining and writing it (`worker`, ms, off the main thread) and how many files it wrote; `respanned`: the files whose segment was the last one with new spans (no cross-file join), `remade`: those made again (joined) */
  graph?: { counts: { nodes: number; edges: number }; slices: Record<string, { file: string }>; ms: number; worker: number; written: number; respanned: string[]; remade: string[] }
  /** how many modules this build compiled (the others came from the incremental cache) */
  compiled?: number
  /** how many sources this build read (an unchanged one is known by its stat and not read) */
  read?: number
  /** --audience: audience.json (the audience; per table, the routes it has and how many were removed) */
  audience?: { audience: string; tables: { table: string; routes: string[]; removed: number }[] }
  /** semantic shaking (libraries with qat.shake.json): shake.json */
  shake?: { libraries: { name: string; calls: any[]; flags: Record<string, { kept: boolean; gates: string; why: any[] }> }[] }
  /** locale-split messages (locales/*.json): i18n.json */
  i18n?: { locales: string[]; chunks: Record<string, { keys: number; whole?: string; files: Record<string, string> }>; routes: Record<string, Record<string, string[]>>; missing: Record<string, string[]> }
  /** the deploy adapter (package.json#qat.adapter) and what it wrote: `--static`'s pages, the sitemap, the edge worker */
  deploy?: {
    adapter: 'node' | 'edge' | 'edge-cloudflare' | 'static'
    static?: { pages: { path: string; file: string; status: number }[]; skipped: { pattern: string; why: string }[]; sitemap: string[] | null; shell: string | null }
    sitemap?: string[]
    /** `compatibilityFlags`: what an `edge-cloudflare` Worker needs (`['nodejs_compat']`) */
    edge?: { size: number; pages: string[]; compatibilityFlags?: string[] }
  }
}

export interface PreviewOptions {
  root?: string
  out?: string
  port?: number
  log?: Log
  /** `--target`: `'edge'` serves the edge adapter's build (dist/server/fetch.mjs; `edge` or `edge-cloudflare`) and reports what it leaves to the browser (QX-EDGE-NO-ALS, QX-EDGE-NO-EVAL); `'node'` / `'static'` (or none): as before */
  target?: 'node' | 'edge' | 'static'
  /** one address to bind and to name in `url` (a client build's server): `'127.0.0.1'` in tests; none: every interface, named localhost */
  host?: string
}

export interface CssOptions {
  root?: string
  lang?: string
  build?: boolean
  plugins?: { css(text: string, file: string): Promise<string> } | null
}

export interface InitOptions {
  shell?: boolean
  remote?: string | null
  /** only AGENTS.md and CLAUDE.md, into an existing project */
  agents?: boolean
  /** a whole app to start from: `admin`, `shop` or `docs` (templates/<name>/) */
  template?: string | null
  log?: Log
}

export interface Env {
  all: Record<string, string>
  /** what the browser gets inlined (build-time public variables, MODE, DEV, PROD, BASE_URL) */
  client: Record<string, string | boolean>
  /** public variables supplied at deploy time (`PUBLIC_X=runtime`) */
  runtime: string[]
  /** name → the file (or `process env QAT_PUBLIC_X`) it came from */
  sources: Record<string, string>
  names: { public: string[]; private: string[] }
  /** the names the mode's files declare, with a value or none (`PUBLIC_X=`): what env.d.ts types */
  declared?: string[]
}

export interface MigrateOptions {
  to?: 'tsx' | 'qx'
  audit?: boolean
  json?: boolean
  dry?: boolean
  writePackage?: boolean
  /** what still holds React stays React, as islands (D122) */
  keepUnconverted?: boolean
  /** each TODO:qat to the agent connected to `qatjs mcp` (D123) */
  ai?: boolean
  /** --ai without asking */
  yes?: boolean
  log?: Log
}
export interface MigrateConstruct {
  kind: string
  auto: boolean
  line: number
  residual?: boolean
}
export interface MigrateFileReport {
  file: string
  out?: string
  constructs: number
  auto: number
  todos: string[]
  errors: string[]
  error?: string
  code?: string
}
export interface MigrateReport {
  to: string
  tests: string[]
  unresolved: [string, number][]
  files: MigrateFileReport[]
  constructs: number
  auto: number
  coverage: number
  /** --keep-unconverted: the files kept as React islands */
  bridged: { file: string; react: string; constructs: number }[]
  /** constructs that run as React in those islands */
  bridgedConstructs: number
  /** the packages the islands import (kept by --write-package) */
  islandPackages: string[]
  /** the REACT_APP_* / VITE_* variables the app reads that no .env file defines: written to .env as `PUBLIC_X=runtime` */
  envRuntime: string[]
  /** the tsconfig.json compiler options migrate set for Qat */
  tsconfig?: string[]
  /** --ai: proposals the agent made, and those applied */
  proposed?: number
  applied?: number
}
export interface AuditRow {
  name: string
  range: string
  verdict: 'works as is' | 'replaced by' | 'keep via bridge-react' | 'keep via bridge-angular' | 'no equivalent'
  detail: string
}
