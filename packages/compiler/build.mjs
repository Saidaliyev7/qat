// Bundles src/index.ts → dist/index.js for Node (oxc-parser stays external); tsc emits declarations.
import { build } from 'esbuild'
await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  outfile: 'dist/index.js',
  external: ['oxc-parser'],
  sourcemap: true,
  logLevel: 'warning',
})
