// qat/ui is installed by copy: this copies every component of @qat/ui into src/ui/ (as `qat add`
// will), so the gallery renders exactly what an app gets. Run before `qat dev` / `qat compress`.
import { cpSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const from = fileURLToPath(import.meta.resolve('@qat/ui/package.json').replace(/package\.json$/, 'components'))
const to = fileURLToPath(new URL('src/ui', import.meta.url))
rmSync(to, { recursive: true, force: true })
cpSync(from, to, { recursive: true })
