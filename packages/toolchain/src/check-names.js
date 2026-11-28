// QX-FILE-CASE (D358): a component file whose extension is written in capitals — `Card.QX`, as a
// file made on a phone or exported by a tool may be — is not compiled: every command takes `.qx`
// for a component and anything else for what it says it is. The app then failed where the file
// was imported, with the parser's word for JSX in a script. Said by `qatjs check`, at the file.
import { existsSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * @param {string} root
 * @returns {{ file: string, line: number, col: number, endLine: number, endCol: number, start: number, end: number, code: string, severity: 'error', message: string }[]}
 */
export function checkFileCase(root) {
  /** @type {ReturnType<typeof checkFileCase>} */ const out = []
  const walk = (/** @type {string} */ dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue
      const f = join(dir, e.name)
      if (e.isDirectory()) walk(f)
      else if (/\.qx$/i.test(e.name) && !e.name.endsWith('.qx'))
        out.push({ file: relative(root, f).replaceAll('\\', '/'), line: 1, col: 1, endLine: 1, endCol: 1, start: 0, end: 0, code: 'QX-FILE-CASE', severity: 'error', message: `${e.name} is not read as a component: its extension is written ${e.name.slice(-3)}, and a component's is .qx (rename it to ${e.name.slice(0, -3)}.qx)` })
    }
  }
  if (existsSync(join(root, 'src'))) walk(join(root, 'src'))
  return out.sort((a, b) => (a.file < b.file ? -1 : 1))
}
