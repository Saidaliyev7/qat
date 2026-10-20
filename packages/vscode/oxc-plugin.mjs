// esbuild: bundled code imports src/oxc-parser.ts instead of oxc-parser (no raw transfer inside
// Electron, see there); that module imports the real one, which stays external.
import { fileURLToPath } from 'node:url'

const shim = fileURLToPath(new URL('./src/oxc-parser.ts', import.meta.url))

export const electronOxc = {
  name: 'oxc-parser-for-electron',
  setup(build) {
    build.onResolve({ filter: /^oxc-parser$/ }, (args) => (args.importer === shim ? { path: 'oxc-parser', external: true } : { path: shim }))
  },
}
