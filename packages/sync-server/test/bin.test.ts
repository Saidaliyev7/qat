// The relay's command (D375): started without saying who may join, it listened and closed every
// join with 4003. It now asks: --allow-all, or the app's own server with onJoin.
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import WebSocket from 'ws'

const bin = fileURLToPath(new URL('../bin/qatjs-sync-server.js', import.meta.url))

describe('qatjs-sync-server', () => {
  it('without --allow-all it does not start: exit 1, and what to say', () => {
    const r = spawnSync(process.execPath, [bin, '--port', '0'], { encoding: 'utf8' })
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('say who may join a room')
    expect(r.stderr).toContain('--allow-all')
    expect(r.stderr).toContain('onJoin')
  })
  it('--allow-all: it says it is open, and a client joins', async () => {
    const port = 43100 + Math.floor(Math.random() * 800)
    const child = spawn(process.execPath, [bin, '--allow-all', '--port', String(port)])
    try {
      const line = await new Promise<string>((ok, no) => {
        child.stdout.once('data', (d) => ok(String(d)))
        child.once('exit', (c) => no(new Error('exited ' + c)))
      })
      expect(line).toContain('open to anyone who reaches this port (--allow-all)')
      const ws = new WebSocket(`ws://localhost:${port}/__qat/sync?room=todos`)
      // (a refused join is closed at once, 4003: this one stays open)
      const first = await new Promise<string>((ok) => {
        ws.once('open', () => setTimeout(() => ok('open'), 300))
        ws.once('close', (code) => ok('closed ' + code))
        ws.once('error', (e) => ok('error ' + e.message))
      })
      expect(first).toBe('open')
      ws.close()
    } finally {
      child.kill()
    }
  }, 20_000)
})
