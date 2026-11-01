// qat/ui is installed by copy (`qat add VaultUnlock` copies the same): the vault's components and
// the ones they build on, into src/ui/. Run before `qat dev` / `qat compress`.
import { cpSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const from = fileURLToPath(new URL('../../packages/ui/components/', import.meta.url))
const to = fileURLToPath(new URL('src/ui/', import.meta.url))
rmSync(to, { recursive: true, force: true })
for (const c of ['_core', 'banner', 'button', 'checkbox', 'input', 'vault']) cpSync(from + c, to + c, { recursive: true })
