// Bundles src → dist for Node (dependencies stay external); tsc emits declarations.
import { build } from 'esbuild'
await build({
  entryPoints: ['src/index.ts', 'src/server.ts', 'src/check-worker.ts', 'src/styles.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  outdir: 'dist',
  packages: 'external',
  sourcemap: true,
  logLevel: 'warning',
})
