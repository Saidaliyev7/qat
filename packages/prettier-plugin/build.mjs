// Bundles src → dist for Node (dependencies stay external); tsc emits declarations.
import { build } from 'esbuild'
await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  outfile: 'dist/index.js',
  packages: 'external',
  sourcemap: true,
  logLevel: 'warning',
})
