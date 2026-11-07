// qat/ui is installed by copy: this copies every component of @qatjs/ui into src/ui/ (as `qatjs add`
// will), so the gallery renders exactly what an app gets. Run before `qatjs dev` / `qatjs compress`.
import { cpSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const from = fileURLToPath(import.meta.resolve('@qatjs/ui/package.json').replace(/package\.json$/, 'components'))
const to = fileURLToPath(new URL('src/ui', import.meta.url))
rmSync(to, { recursive: true, force: true })
cpSync(from, to, { recursive: true })
