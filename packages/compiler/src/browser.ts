/**
 * @qatjs/compiler for the browser (the playground's engine, Phase 5): the same compiler as the Node
 * build — `compile`, `check` (the compiler's own diagnostics; no TypeScript language service),
 * `compileRoutes`, `qx2tsx` — with the parser's WASM build. Built by build-browser.mjs into one
 * ESM file, dist/browser/qat-compiler.js.
 */
export { compile, check, compileRoutes, qx2tsx, reactAttr, toJSON, DIAGNOSTICS, RESERVED, hash, type CompileOptions, type CompileResult, type Diagnostic } from './index'
