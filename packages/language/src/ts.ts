/**
 * The classic TypeScript API (the compiler and language service as a JavaScript library), which
 * Volar, the language server and the 5.x–6.x type check use: the project's own TypeScript when it
 * is 5.x–6.x, else the 6.x this package brings — TypeScript 7 is native and has no such API (its
 * type check goes through native.ts, D121). Resolved on first use, not on import: the editor's
 * language server gets its TypeScript from the editor (`tsdk`) and may ship neither.
 */
import { createRequire } from 'node:module'

let loaded: typeof import('typescript-6') | undefined
function load(): typeof import('typescript-6') {
  if (loaded) return loaded
  const require = createRequire(import.meta.url)
  let own: any = null
  try {
    own = require('typescript')
  } catch {}
  return (loaded = typeof own?.createProgram === 'function' ? own : require('typescript-6'))
}

const ts = new Proxy({} as typeof import('typescript-6'), { get: (_, key) => (load() as any)[key] })
export default ts
