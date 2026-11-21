#!/usr/bin/env node
import { main } from '../src/cli.js'
// (a command that cannot go on says why, in its one sentence — not with Node's stack over it;
// QAT_DEBUG=1 shows where it came from)
try {
  process.exitCode = await main(process.argv.slice(2))
} catch (e) {
  if (process.env.QAT_DEBUG || !(e instanceof Error) || !/^qatjs? /.test(e.message)) throw e
  console.error(e.message)
  process.exitCode = 1
}
