// The content plugin's modules (plugins/content.js), typed for the pages that import them.
declare module '~content' {
  export interface Heading { id: string; title: string; level: 2 | 3 }
  export interface Page { slug: string; title: string; description: string; html: string; toc: Heading[] }
  /** every page, in order: its address (`''` is the front page) and title */
  export const pages: { slug: string; title: string }[]
  /** one page's content, or null */
  export function page(slug: string): Promise<Page | null>
}
