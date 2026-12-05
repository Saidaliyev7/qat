#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// The reference relay for @qatjs/core/sync, on its own (Phase 12 B1, D312):
//   qatjs-sync-server --allow-all [--port 4310] [--store memory | file:<dir>]
//                                                                  serve rooms at /__qat/sync, to
//                                                                  anyone who reaches the port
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
} else if (!args.includes('--allow-all')) {
  // (who may join is said, not assumed: without it the relay started, and closed every join with
  // 4003 — a server that looked up and let nobody in, D375. A relay that checks a session is the
  // app's own server: attach(server, relay, { onJoin }).)
  console.error(`qatjs-sync-server: say who may join a room.
  --allow-all   anyone who can reach this port joins any room and writes to it: for development,
                or behind a proxy that has checked who asks
  In production, run the relay in your own server and check the request's session:
    attach(server, relay({ store }), { onJoin: (request, room) => mayWrite(request, room) })`)
  process.exit(1)
} else {
  const port = Number(opt('--port') ?? 4310)
  const server = attach(createServer((_, res) => res.writeHead(404).end()), r, { onJoin: () => true })
  server.listen(port, () => console.log(`qatjs-sync-server: rooms at ws://localhost:${port}/__qat/sync (${spec}) — open to anyone who reaches this port (--allow-all)`))
  const stop = () => r.flush().finally(() => process.exit(0))
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}
