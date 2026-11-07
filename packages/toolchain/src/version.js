// The toolchain's own version (its package.json). `qatjs init` and `qatjs migrate --write-package`
// write `^<version>` as the range of the Qat packages: every Qat package is released with the
// same version.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// (a path, not `new URL(…)`: under happy-dom the global URL is not Node's, and fs refuses it)
const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json')

/** this package's version, e.g. `0.9.0-next.0` */
export const VERSION = /** @type {string} */ (JSON.parse(readFileSync(file, 'utf8')).version)

/** the range a new or migrated app depends on: `^<version>` */
export const RANGE = `^${VERSION}`
