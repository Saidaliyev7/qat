// The one place a request is read (D330): the path a URL names, the file it may be under a
// folder, the origin an answer may go to, a dot file.
import { posix, win32 } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fileUnder, hidden, inside, localOrigin, pathOf, servedAs } from '../src/safe'

describe('pathOf', () => {
  it('decodes; a malformed %-escape is the path as written, never a throw', () => {
    expect(pathOf('/a%20b?x=1#h')).toBe('/a b')
    expect(pathOf('/%E0%A4%A')).toBe('/%E0%A4%A')
    expect(pathOf(undefined)).toBe('/')
    expect(pathOf('/x%2F..%2Fserver/entry.mjs')).toBe('/x/../server/entry.mjs')
  })
})

describe('fileUnder', () => {
  it('a file of the folder, however the path is spelled; null outside it', () => {
    expect(fileUnder('/app/dist', '/a.js', posix)).toBe('/app/dist/a.js')
    expect(fileUnder('/app/dist', '//server/x.mjs', posix)).toBe('/app/dist/server/x.mjs')
    expect(fileUnder('/app/dist', '/x/../server/x.mjs', posix)).toBe('/app/dist/server/x.mjs')
    for (const out of ['/../package.json', '/../../etc/passwd', '/a/../../x', '/..', '/a\0b']) expect([out, fileUnder('/app/dist', out, posix)]).toEqual([out, null])
    // (a sibling that shares the prefix is outside)
    expect(inside('/app', '/app2/x', posix)).toBe(false)
  })
  it('on Windows: either separator, and %5C.. is a way out', () => {
    expect(fileUnder('C:\\app\\dist', '/a.js', win32)).toBe('C:\\app\\dist\\a.js')
    expect(fileUnder('C:\\app\\dist', '/..\\..\\secret.txt', win32)).toBe(null)
    expect(fileUnder('C:\\app\\dist', '/x/..\\..\\y', win32)).toBe(null)
    expect(servedAs('C:\\app\\dist', 'C:\\app\\dist\\server\\entry.mjs', win32)).toBe('/server/entry.mjs')
  })
  it('servedAs: the path the file itself has', () => {
    expect(servedAs('/app/dist', fileUnder('/app/dist', '//server//x.mjs', posix)!, posix)).toBe('/server/x.mjs')
  })
})

describe('hidden', () => {
  it('a dot file or folder anywhere in the path; .well-known is not one', () => {
    for (const p of ['/.env', '/.env.local', '/.git/config', '/a/.b/c.js', '/a/.htaccess']) expect([p, hidden(p)]).toEqual([p, true])
    for (const p of ['/', '/a.b/c', '/.well-known/security.txt', '/file.env', '/a/./b', '/a..b']) expect([p, hidden(p)]).toEqual([p, false])
  })
})

describe('localOrigin', () => {
  it('this machine’s pages and the host the request names; no other site', () => {
    expect(localOrigin('http://localhost:5173', 'localhost:3000')).toBe('http://localhost:5173')
    expect(localOrigin('http://app.localhost:5173', 'x')).toBe('http://app.localhost:5173')
    expect(localOrigin('http://127.0.0.1:1', 'x')).toBe('http://127.0.0.1:1')
    expect(localOrigin('http://[::1]:8080', 'x')).toBe('http://[::1]:8080')
    expect(localOrigin('http://192.168.1.5:4000', '192.168.1.5:3000')).toBe('http://192.168.1.5:4000')
    for (const o of ['https://evil.example', 'http://localhost.evil.example', 'http://192.168.1.6:4000', 'null', '', undefined, 'not a url']) expect([o, localOrigin(o, '192.168.1.5:3000')]).toEqual([o, ''])
  })
})
