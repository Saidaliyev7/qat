// SPDX-License-Identifier: MIT
// unit `template`: parsed-once templates (always kept; SVG templates are the `svg` unit).
import { R } from './renderer'

/**
 * Parse `html` once (lazily) and return a cloner. Compiled from static JSX, hoisted to module scope.
 * @example const tpl = template('<tr><td> </td></tr>'); const tr = tpl()
 */
export function template(html: string, svg?: boolean): () => Node {
  let t: (() => Node) | undefined
  return () => (t ||= R.template(html, svg))()
}
