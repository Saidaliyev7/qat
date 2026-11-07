// qat/ui is installed by copy (`qatjs add VaultUnlock` copies the same): the vault's components and
// the ones they build on, into src/ui/. Run before `qatjs dev` / `qatjs compress`.
import { cpSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const from = fileURLToPath(new URL('../../packages/ui/components/', import.meta.url))
const to = fileURLToPath(new URL('src/ui/', import.meta.url))
rmSync(to, { recursive: true, force: true })
for (const c of ['_core', 'banner', 'button', 'checkbox', 'input', 'vault']) cpSync(from + c, to + c, { recursive: true })
