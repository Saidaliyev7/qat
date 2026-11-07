// What the compiler takes from Node. The browser build (build-browser.mjs) swaps in
// platform.browser.ts: the playground compiles without fs, path or module.
import { readFileSync } from 'node:fs'
import * as nodeModule from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export { dirname, resolve }
export const readFile = (path: string) => readFileSync(path, 'utf8')
/**
 * erase leftover TypeScript, keeping positions (Node's own stripper, Node ≥ 22.13; its warning is
 * silenced). Without it (Node 22.12) the safety net reports instead, as in the browser.
 */
export function stripTypes(text: string): string {
  const strip = (nodeModule as { stripTypeScriptTypes?: (code: string, options: { mode: 'strip' }) => string }).stripTypeScriptTypes
  if (!strip) throw new Error('TypeScript syntax the compiler does not erase itself (Node ≥ 22.13 strips it)')
  const emit = process.emitWarning
  process.emitWarning = () => {}
  try {
    return strip(text, { mode: 'strip' })
  } finally {
    process.emitWarning = emit
  }
}

/** path of the environment declarations every shadow references */
// (string paths, not `new URL`: DOM test environments replace the global URL class)
export const QX_ENV = import.meta.url.startsWith('file:') ? join(dirname(fileURLToPath(import.meta.url)), '../types/qx-env.d.ts') : '@qatjs/compiler/qx-env.d.ts' // bundled elsewhere: callers pass `env`
