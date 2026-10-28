// A free port for a server a test suite starts (owner, 2026-10-28: a leftover process must never
// block a suite). Chosen once per run by the operating system (port 0), and kept in the
// environment: Playwright evaluates its config again in each worker, and the workers inherit it.
import { execFileSync } from 'node:child_process'

const PICK = "const s=require('node:net').createServer().listen(0,()=>{process.stdout.write(String(s.address().port));s.close()})"

/**
 * the port for `name` in this run (QAT_TEST_PORT_<NAME>), picked the first time
 * @param {string} name
 */
export function freePort(name) {
  const key = `QAT_TEST_PORT_${name.toUpperCase().replace(/\W/g, '_')}`
  return Number((process.env[key] ??= execFileSync(process.execPath, ['-e', PICK], { encoding: 'utf8' })))
}
