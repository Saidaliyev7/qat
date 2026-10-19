// The extension host loads extensions with require(): one CommonJS bundle; the server stays a
// separate (ESM) process from @qat/language.
import { build } from 'esbuild'
await build({
  entryPoints: ['src/extension.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  outfile: 'dist/extension.cjs',
  external: ['vscode', '@qat/language/server'],
  sourcemap: true,
  logLevel: 'warning',
})
