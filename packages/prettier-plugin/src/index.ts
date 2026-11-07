/**
 * @qatjs/prettier-plugin — Prettier for `.qx` files.
 *
 * The code and JSX are formatted by Prettier's own TypeScript printer, so a `.qx` file looks like a
 * `.tsx` file formatted with the same options; blocks are indented like elements, directives and
 * modifiers are kept as written, and the top-level `<style>` goes through the CSS (or SCSS/Less)
 * printer.
 *
 * @example
 * // .prettierrc
 * { "plugins": ["@qatjs/prettier-plugin"] }
 */
import type { AstPath, Parser, Plugin, Printer, SupportLanguage } from 'prettier'
import { doc } from 'prettier'
import { formatQx } from './format'

export { formatQx, type FormatOptions } from './format'

/** the parser's result: the whole file, already formatted */
interface QxRoot {
  type: 'qx-root'
  text: string
  start: number
  end: number
}

export const languages: SupportLanguage[] = [
  { name: 'Qat', parsers: ['qx'], extensions: ['.qx'], vscodeLanguageIds: ['qat'] },
]

export const parsers: Record<string, Parser<QxRoot>> = {
  qx: {
    astFormat: 'qx',
    // formatting happens here, where Prettier allows async work (the embedded TS and CSS formats)
    async parse(text, options) {
      return { type: 'qx-root', text: await formatQx(text, options), start: 0, end: text.length }
    },
    locStart: (node) => node.start,
    locEnd: (node) => node.end,
  },
}

export const printers: Record<string, Printer<QxRoot>> = {
  qx: {
    // literal lines: the text is final, nothing is re-indented or trimmed
    print: (path: AstPath<QxRoot>) => doc.builders.join(doc.builders.literalline, path.node.text.split('\n')),
  },
}

const plugin: Plugin<QxRoot> = { languages, parsers, printers }
export default plugin
