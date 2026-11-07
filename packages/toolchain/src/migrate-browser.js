// The migrate playground's engine (dist/browser/qat-migrate.js, built by build-browser.mjs): the
// converter and the import audit, pure functions of the source text. In the bundle, @qatjs/compiler
// is its browser build's source, oxc-parser its WASM build (one parser for both: oxc-parser.wasm
// next to the file, or `globalThis.__QAT_PARSER_WASM__`), and node:fs / node:path are stubs —
// convert() reads no file.
export { auditImports, convert, importsOf, packageOf } from './migrate.js'
