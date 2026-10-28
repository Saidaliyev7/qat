// A static page's `style:` values (D248) go to a file, so `style-src 'self'` holds: the page's
// `<style data-qat-css="qs">` becomes `assets/qs-<hash>.css`, linked with its integrity. A page
// without one is returned unchanged; the nonce placeholder is secure.js's.
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NONCE as SERVER_NONCE } from '../../server/src/styles'
import { NONCE } from '../src/secure.js'
import { styleFile } from '../src/static.js'

describe('styleFile', () => {
  it('moves the page’s style: rules to a hashed file, linked with its integrity, under the base', () => {
    const out = mkdtempSync(join(tmpdir(), 'qat-qs-'))
    const css = '[data-qs="1"]:not([style]){top:432px}'
    const html = `<html><head><link rel="stylesheet" href="/site.css"><style data-qat-css="qs" nonce="${NONCE}">${css}</style></head><body><p data-qs="1">x</p></body></html>`
    const page = styleFile(html, out, '/shop/')
    const m = /<link rel="stylesheet" href="\/shop\/(assets\/qs-[\w-]{8}\.css)" integrity="sha384-[\w+/=]+">/.exec(page)
    expect(m).not.toBe(null)
    expect(readFileSync(join(out, m![1]), 'utf8')).toBe(css)
    expect(page).not.toContain('<style')
  })
  it('a page without them is returned as it is', () => {
    const html = '<html><head><style data-qat-css="a">p{}</style></head><body></body></html>'
    expect(styleFile(html, mkdtempSync(join(tmpdir(), 'qat-qs-')))).toBe(html)
  })
  it('the server writes the placeholder secure.js documents', () => {
    expect(SERVER_NONCE).toBe(NONCE)
  })
})
