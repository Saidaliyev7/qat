// The modules plugins/docs.js makes (typed for `qatjs check` and the editor).
declare module '~docs' {
  export interface Heading {
    level: 2 | 3
    id: string
    text: string
  }
  export interface PageInfo {
    slug: string
    title: string
    group: string
  }
  export interface Doc {
    slug: string
    title: string
    description: string
    html: string
    /** its h2 and h3 (the docs layout's "On this page") */
    toc: Heading[]
  }
  export const groups: string[]
  export const pages: PageInfo[]
  /** one page's content (its own chunk), or null when there is no such page */
  export function doc(slug: string): Promise<Doc | null>
}
declare module '~docs/page/*' {
  const doc: import('~docs').Doc
  export default doc
}
/** the URL of the search index (JSON) */
declare module '~docs/search' {
  const url: string
  export default url
}
/** the playgrounds' files, as URLs */
declare module '~docs/play' {
  export const worker: string
  export const compiler: string
  export const migrate: string
  export const wasm: string
}
declare module '~docs/samples' {
  const samples: {
    qx: { source: string; code: string; diagnostics: any[] }
    react: { source: string; tsx: any; qx: any; audit: { name: string; verdict: string; detail: string }[] }
  }
  export default samples
}
declare module '~docs/data/benchmark' {
  const data: any
  export default data
}
declare module '~docs/data/agents' {
  const data: any
  export default data
}
/** qat/ui's pages (/ui/<slug>) */
declare module '~docs/ui' {
  export interface UIComponent {
    name: string
    tag: string
    description: string
    props: { name: string; type: string; attribute: boolean }[]
    events: { name: string; type: string }[]
  }
  export interface UIPage {
    slug: string
    name: string
    add: string
    keys: [string, string][]
    components: UIComponent[]
    /** the example's source and the `qatjs add` command, as code blocks (HTML) */
    source: string
    addCode: string
  }
  /** one page's data (its own chunk), or null when there is no such page */
  export function ui(slug: string): Promise<UIPage | null>
}
/** the landing page's numbers and code (plugins/docs.js: read from result files, compiled at build) */
declare module '~docs/home' {
  const home: {
    slug: 'home'
    /** gzip bytes, from scripts/size/frozen.json */
    core: number
    resume: number
    later: number
    ssr: { p95: number; p50: number; requests: number; lines: string; file: string }
    migrate: { converted: number; constructs: number; percent: number; todoLines: number; file: string }
    bill: { html: string; gzip: number }
    account: { qx: string; tsx: string; same: boolean; gzip: number; tsxGzip: number }
    check: { html: string; findings: number }
    react: { before: string; after: string }
  }
  export default home
}
declare module '~docs/archive' {
  /** every page of every minor served: the previous one's (docs/archive/<minor>/) and the current one's */
  export const paths: { minor: string; slug: string }[]
  /** one page of a minor, or null */
  export function archived(minor: string, slug: string): Promise<(import('~docs').Doc & { minor: string; current: boolean }) | null>
}
