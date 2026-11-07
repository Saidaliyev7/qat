#!/usr/bin/env node
// `qat`: the command's old name, kept for one release. The command is `qatjs` (14 D).
process.stderr.write('qat: the command is qatjs now — qat is a deprecated alias, gone in the next release\n')
const { main } = await import('../src/cli.js')
process.exitCode = await main(process.argv.slice(2))
