// Versioned docs (11b B3, D303): the previous minor's docs (docs/archive/<minor>/, written by
// scripts/docs/archive-docs.mjs) are pages of their own, served at /v/<minor>/<page>; their links
// stay among them. The site shows one archived minor beside the current docs.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, test } from 'vitest'
import { archives } from '../plugins/docs.js'
import { docHref } from '../plugins/markdown.js'

const dir = join(import.meta.dirname, '.archive')
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('the previous minor\'s docs', () => {
  test('each archived minor with its pages; a page links within its minor, README by name', () => {
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(join(dir, '0.9'), { recursive: true })
    mkdirSync(join(dir, 'notes'), { recursive: true })
    writeFileSync(join(dir, '0.9/README.md'), '# Qat\n\nStart with [state](state.md) and [the router](router.md#links).\n')
    writeFileSync(join(dir, '0.9/state.md'), '# State\n\nBack to [the start](README.md).\n')
    const [m, ...rest] = archives('build', dir)
    expect([rest, m.minor, m.pages.map((p) => p.slug)]).toEqual([[], '0.9', ['README', 'state']])
    expect(m.pages[0].html).toContain('href="/v/0.9/state"')
    // (a page the archive does not have is plain text, as a link out of docs/ is)
    expect(m.pages[0].html).not.toContain('/v/0.9/router')
    expect(m.pages[1].html).toContain('href="/v/0.9/README"')
  })
  test('the current docs link as before', () => {
    expect([docHref('router.md#x'), docHref('./README.md'), docHref('router.md', null, '/v/0.9')]).toEqual(['/router#x', '/docs', '/v/0.9/router'])
  })
})
