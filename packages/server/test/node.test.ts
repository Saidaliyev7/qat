// The node adapter: what serveStatic refuses however the path is spelled, and listen()'s body limit.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { listen, serveStatic } from '../src/node'

const dir = mkdtempSync(join(tmpdir(), 'qat-node-'))
mkdirSync(join(dir, 'server'))
writeFileSync(join(dir, 'server/entry.mjs'), 'SERVER')
writeFileSync(join(dir, 'index.html'), 'SHELL')
writeFileSync(join(dir, 'a.txt'), 'ok')
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const get = async (files: ReturnType<typeof serveStatic>, path: string) => {
  const r = await files(new Request('http://h' + path))
  return r ? await r.text() : null
}

describe('serveStatic', () => {
  it('serves a file of the directory', async () => {
    expect(await get(serveStatic(dir), '/a.txt')).toBe('ok')
  })
  it('refuses the server files and the shell however the path is spelled', async () => {
    const files = serveStatic(dir)
    for (const p of ['/server/entry.mjs', '//server/entry.mjs', '/%2Fserver/entry.mjs', '/x%2F..%2Fserver/entry.mjs', '/server%2Fentry.mjs', '///server//entry.mjs', '//index.html', '/x%2F..%2Findex.html'])
      expect([p, await get(files, p)]).toEqual([p, null])
  })
  it('a custom exclude sees the normalized path too', async () => {
    const files = serveStatic(dir, (p) => p === '/server/entry.mjs')
    expect(await get(files, '//server/entry.mjs')).toBe(null)
    expect(await get(files, '/a.txt')).toBe('ok')
  })
  it('never leaves the directory', async () => {
    expect(await get(serveStatic(dir), '/..%2F..%2Fetc/passwd')).toBe(null)
  })
})

describe('listen', () => {
  const post = (url: string, body: string, headers: Record<string, string> = {}) =>
    new Promise<[number, string]>((resolve, reject) => {
      const r = request(url, { method: 'POST', headers }, (res) => {
        let text = ''
        res.on('data', (b) => (text += b)).on('end', () => resolve([res.statusCode!, text]))
      })
      r.on('error', reject)
      r.end(body)
    })
  it('passes a body within the limit and refuses a larger one with 413', async () => {
    const seen: number[] = []
    const s = await listen(async (request) => (seen.push((await request.text()).length), new Response('done')), 0, { maxBody: 100 })
    try {
      expect(await post(s.url, 'x'.repeat(100))).toEqual([200, 'done'])
      expect((await post(s.url, 'x'.repeat(101)))[0]).toBe(413)
      // (without a content-length: counted as it arrives)
      expect((await post(s.url, 'x'.repeat(500), { 'transfer-encoding': 'chunked' }))[0]).toBe(413)
      expect(seen).toEqual([100])
    } finally {
      await s.close()
    }
  })
})
