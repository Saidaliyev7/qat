// The `qat` command. Phase 2 implements `check`; the other commands arrive in Phase 4.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { check, toJSON } from '@qat/compiler'

const IGNORE = new Set(['node_modules', 'dist', '.git'])

function files(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (IGNORE.has(name) || name.startsWith('.')) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) files(p, out)
    else if (/\.qx(\.(ts|js))?$/.test(name)) out.push(p)
  }
  return out
}

function lintConfig(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).qat?.lint
  } catch {
    return undefined
  }
}

const USAGE = `usage: qat check [dir] [--json]

  check   type-free diagnostics for every .qx file (syntax, macros, lints, component protocol)
          --json   print [{ file, line, col, code, severity, message, fix? }]`

/** @returns the exit code */
export async function main(args) {
  const [cmd, ...rest] = args
  if (cmd !== 'check') {
    console.log(USAGE)
    return cmd ? 1 : 0
  }
  const json = rest.includes('--json')
  const dir = resolve(rest.find((a) => !a.startsWith('--')) ?? '.')
  const sources = {}
  for (const f of files(dir)) sources[relative(dir, f)] = readFileSync(f, 'utf8')
  const diagnostics = check(sources, { lint: lintConfig(dir) })
  if (json) console.log(JSON.stringify(diagnostics.map(toJSON), null, 2))
  else {
    for (const d of diagnostics) console.log(`${d.file}:${d.line}:${d.col} ${d.severity} ${d.code} ${d.message}${d.fix ? `\n  fix: ${d.fix.message}` : ''}`)
    const errors = diagnostics.filter((d) => d.severity === 'error').length
    console.log(`${Object.keys(sources).length} files, ${errors} errors, ${diagnostics.length - errors} warnings`)
  }
  return diagnostics.some((d) => d.severity === 'error') ? 1 : 0
}
