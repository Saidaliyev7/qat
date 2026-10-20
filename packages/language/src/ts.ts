/**
 * The classic TypeScript API (the compiler and language service as a JavaScript library), which
 * Volar, the language server and the 5.x–6.x type check use: the project's own TypeScript when it
 * is 5.x–6.x, else the 6.x this package brings — TypeScript 7 is native and has no such API (its
 * type check goes through native.ts, D121).
 */
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const own = (() => {
  try {
    return require('typescript')
  } catch {
    return null
  }
})()
const ts: typeof import('typescript') = typeof own?.createProgram === 'function' ? own : require('typescript-6')
export default ts
