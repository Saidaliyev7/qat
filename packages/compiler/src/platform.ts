// What the compiler takes from Node. The browser build (build-browser.mjs) swaps in
// platform.browser.ts: the playground compiles without fs, path or module.
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export { dirname, resolve }
export const readFile = (path: string) => readFileSync(path, 'utf8')
/** erase leftover TypeScript, keeping positions (Node's own stripper; its warning is silenced) */
export function stripTypes(text: string): string {
  const emit = process.emitWarning
  process.emitWarning = () => {}
  try {
    return stripTypeScriptTypes(text, { mode: 'strip' })
  } finally {
    process.emitWarning = emit
  }
}

/** path of the environment declarations every shadow references */
// (string paths, not `new URL`: DOM test environments replace the global URL class)
export const QX_ENV = import.meta.url.startsWith('file:') ? join(dirname(fileURLToPath(import.meta.url)), '../types/qx-env.d.ts') : '@qat/compiler/qx-env.d.ts' // bundled elsewhere: callers pass `env`
