#!/usr/bin/env node
import module from 'node:module'
// (the toolchain's own modules, compiled once: Node keeps their code where it keeps its compile
// cache, and the next command starts without compiling them again — Node 22.1 and later)
module.enableCompileCache?.()
const { main } = await import('../src/cli.js')
// (a command that cannot go on says why, in its one sentence — not with Node's stack over it;
// QAT_DEBUG=1 shows where it came from)
try {
  process.exitCode = await main(process.argv.slice(2))
} catch (e) {
  if (process.env.QAT_DEBUG || !(e instanceof Error) || !/^qatjs? /.test(e.message)) throw e
  console.error(e.message)
  process.exitCode = 1
}
