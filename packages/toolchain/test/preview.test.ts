// `qatjs preview`: a prerendered directory serves its own index.html, any other path the app's;
// hashed files are immutable; text and .wasm are gzipped when the client accepts it.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { preview } from '../src/preview.js'

const root = join(process.cwd(), 'packages/toolchain/test/.out/preview')
let server: Awaited<ReturnType<typeof preview>>

/** a raw GET (fetch would decode the gzip itself) */
const get = (path: string, headers: Record<string, string> = {}) =>
  new Promise<{ status: number; headers: Record<string, any>; body: Buffer }>((done, fail) => {
    const req = request(server.url + path, { headers }, (res) => {
      const parts: Buffer[] = []
      res.on('data', (c) => parts.push(c))
      res.on('end', () => done({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(parts) }))
    })
    req.on('error', fail)
    req.end()
  })

beforeAll(async () => {
  rmSync(root, { recursive: true, force: true })
  mkdirSync(join(root, 'dist/assets'), { recursive: true })
  mkdirSync(join(root, 'dist/guide'), { recursive: true })
  writeFileSync(join(root, 'dist/index.html'), '<p>app</p>')
  writeFileSync(join(root, 'dist/guide/index.html'), '<p>guide, prerendered</p>')
  writeFileSync(join(root, 'dist/assets/main-AbCd12_x.js'), 'export const x = 1\n'.repeat(50))
  writeFileSync(join(root, 'dist/assets/parser-AbCd12_y.wasm'), Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]))
  server = await preview({ root, port: 0, log: null })
})
afterAll(async () => {
  await server.close()
  rmSync(root, { recursive: true, force: true })
})

describe('qatjs preview', () => {
  it('a directory with an index.html serves it (with or without the slash); other paths get the app', async () => {
    expect(String((await get('/guide')).body)).toBe('<p>guide, prerendered</p>')
    expect(String((await get('/guide/')).body)).toBe('<p>guide, prerendered</p>')
    expect(String((await get('/')).body)).toBe('<p>app</p>')
    expect(String((await get('/guide/missing')).body)).toBe('<p>app</p>')
    expect(String((await get('/nowhere')).body)).toBe('<p>app</p>')
    expect((await get('/assets')).status).toBe(200) // a directory without index.html: the app
  })

  it('hashed files are immutable, pages are revalidated', async () => {
    expect((await get('/assets/main-AbCd12_x.js')).headers['cache-control']).toContain('immutable')
    expect((await get('/guide')).headers['cache-control']).toBe('no-cache')
  })

  it('gzip when accepted (text and .wasm), identity otherwise', async () => {
    const plain = await get('/assets/main-AbCd12_x.js')
    expect(plain.headers['content-encoding']).toBeUndefined()
    const zipped = await get('/assets/main-AbCd12_x.js', { 'accept-encoding': 'gzip, deflate, br' })
    expect(zipped.headers['content-encoding']).toBe('gzip')
    expect(zipped.headers.vary).toBe('accept-encoding')
    expect(zipped.body.length).toBeLessThan(plain.body.length)
    expect(gunzipSync(zipped.body)).toEqual(plain.body)
    const wasm = await get('/assets/parser-AbCd12_y.wasm', { 'accept-encoding': 'gzip' })
    expect(wasm.headers['content-type']).toBe('application/wasm')
    expect(wasm.headers['content-encoding']).toBe('gzip')
  })
})
