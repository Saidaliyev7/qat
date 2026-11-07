#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// The reference relay for @qatjs/core/sync, on its own (Phase 12 B1, D312):
//   qatjs-sync-server [--port 4310] [--store memory | file:<dir>]   serve rooms at /__qat/sync
//   qatjs-sync-server --room <name> [--store file:<dir>]            inspect a room: its version, size
//                                                                  and clients, never its content
import { createServer } from 'node:http'
import { attach, file, memory, relay } from '../dist/index.js'

const args = process.argv.slice(2)
const opt = (/** @type {string} */ k) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined)
const spec = opt('--store') ?? 'memory'
const store = spec.startsWith('file:') ? file(spec.slice(5)) : memory()
const r = relay({ store })
const name = opt('--room')
if (name) {
  console.log(JSON.stringify(await r.inspect(name), null, 2))
} else {
  const port = Number(opt('--port') ?? 4310)
  const server = attach(createServer((_, res) => res.writeHead(404).end()), r)
  server.listen(port, () => console.log(`qatjs-sync-server: rooms at ws://localhost:${port}/__qat/sync (${spec})`))
  const stop = () => r.flush().finally(() => process.exit(0))
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}
