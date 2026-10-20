// The modules plugins/docs.js makes (typed for `qat check` and the editor).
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
    toc: Heading[]
  }
  export interface Doc {
    slug: string
    title: string
    description: string
    html: string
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
