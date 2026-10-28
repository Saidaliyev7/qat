/**
 * What the editor shows, in one language (9b B6, D249): a hover is a Markdown card — the thing's
 * name in mono on the title line, a table of facts, at most one code block, and a footer line of
 * links (`Open · Explain · Docs`), never a paragraph of prose; an inlay hint is `· text`, at most 24
 * characters, one per node. `test/cards.test.ts` holds them to it.
 */

/** where the docs of a subject are (the repository's docs/, as the site renders them) */
export const DOCS = 'https://github.com/Saidaliyev7/qat/blob/main/docs/'

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ')

export interface Card {
  /** the thing's name (rendered in mono) and what it is */
  name: string
  kind?: string
  /** the facts: a header row, then rows */
  table?: { head: [string, string]; rows: [string, string][] }
  code?: { lang: string; text: string }
  /** the footer: label → link (`Open`, `Explain`, `Docs`), in that order */
  links?: [string, string][]
}

/** a hover card's Markdown */
export function card(c: Card): string {
  const parts = ['`' + c.name + '`' + (c.kind ? ` · ${c.kind}` : '')]
  if (c.table?.rows.length) parts.push(`| ${c.table.head.map(cell).join(' | ')} |\n|---|---|\n${c.table.rows.map((r) => `| ${r.map(cell).join(' | ')} |`).join('\n')}`)
  if (c.code) parts.push('```' + c.code.lang + '\n' + c.code.text + '\n```')
  if (c.links?.length) parts.push(c.links.map(([label, href]) => `[${label}](${href})`).join(' · '))
  return parts.join('\n\n')
}

/** the longest an inlay hint may be, its `· ` included */
export const HINT_MAX = 24

/** an inlay hint's label: `· text`, cut to 24 characters */
export const hint = (text: string) => {
  const t = '· ' + text.replace(/\s+/g, ' ').trim()
  return t.length > HINT_MAX ? t.slice(0, HINT_MAX - 1) + '…' : t
}

/** `command:` link for the extension (VS Code renders it in a trusted hover) */
export const command = (name: string, args: unknown[]) => `command:${name}?${encodeURIComponent(JSON.stringify(args))}`
