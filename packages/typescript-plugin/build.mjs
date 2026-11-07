// tsserver loads plugins with require(): one CommonJS bundle (TypeScript itself stays external).
import { build } from 'esbuild'
await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  outfile: 'dist/index.cjs',
  external: ['typescript', 'oxc-parser', '@qatjs/compiler/qx-env.d.ts'],
  sourcemap: true,
  // the bundled compiler computes a default path from import.meta.url at load; give it one
  define: { 'import.meta.url': '__qat_url' },
  banner: { js: "const __qat_url = require('node:url').pathToFileURL(__filename).href;" },
  logLevel: 'warning',
})
