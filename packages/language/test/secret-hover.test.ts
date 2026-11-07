// The hover over a secret (13.1, D318): a card — its name, `🔒 secret`, where it came from as the
// one table, a link to the docs — and never its value. Nothing for a plain value.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { secretHover } from '../src/secrets'

describe('the hover over a secret', () => {
  it('names where it came from, as a card; nothing for a plain value', () => {
    const dir = mkdtempSync(join(tmpdir(), 'qat-hover-'))
    try {
      mkdirSync(join(dir, 'src'))
      const text = `import { secret } from '@qatjs/core/secret'\nimport { build } from './pay.js'\nconst card = secret('4111 1111')\nconst payload = build(card)\nconst id = 7\nexport default function A() { return <p>{payload.card}{id}</p> }\n`
      writeFileSync(join(dir, 'src/pay.js'), `export function build(card) { return { card } }\n`)
      writeFileSync(join(dir, 'src/a.qx'), text)
      const at = text.lastIndexOf('payload') + 2
      const md = secretHover(dir, join(dir, 'src/a.qx'), text, at)!
      expect(md.split('\n\n')).toEqual(['`payload` · 🔒 secret', '| From | Path |\n|---|---|\n| secret(…) | card → build() → payload |', '[Docs](https://github.com/Saidaliyev7/qat/blob/main/docs/secrets.md)'])
      expect(md).not.toContain('4111')
      expect(secretHover(dir, join(dir, 'src/a.qx'), text, text.lastIndexOf('{id}') + 1)).toBeNull()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
