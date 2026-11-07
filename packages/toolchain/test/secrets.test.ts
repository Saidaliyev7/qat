// The build's secret gate (13.1, D318): `qatjs compress` asks secretErrors() before it writes
// anything — a secret that reaches a sink stops it, with the flow's path; an app whose secrets stay
// in their views builds; an app without secrets is not read for them.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { appSources, secretErrors, usesSecrets } from '../src/secrets.js'

const appWith = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), 'qat-secrets-'))
  for (const [f, text] of Object.entries(files)) mkdirSync(join(dir, f, '..'), { recursive: true }), writeFileSync(join(dir, f), text)
  return dir
}

describe('the build’s secret gate', () => {
  it('a leak: its error with the path; kept in the view: none; no secrets: not read', async () => {
    const leak = appWith({ 'src/main.js': `import { secret } from '@qatjs/core/secret'\nconst card = secret('4111')\nfetch('/pay?c=' + card)\n` })
    const clean = appWith({ 'src/a.qx': `import { secret } from '@qatjs/core/secret'\nconst card = secret('4111')\nexport default function A() { return <p>{card}</p> }\n` })
    const none = appWith({ 'src/main.js': `fetch('/x')\n` })
    try {
      expect(await secretErrors(leak)).toEqual([expect.stringMatching(/^src\/main\.js:3:1 QX-SECRET-TO-SERVER `card → fetch\(\)`/)])
      expect(await secretErrors(clean)).toEqual([])
      expect([await usesSecrets(none), Object.keys(appSources(none))]).toEqual([false, ['src/main.js']])
      // (compress asks it before Rolldown runs)
      expect(readFileSync(join(import.meta.dirname, '../src/compress.js'), 'utf8')).toMatch(/secretErrors\(root\)[\s\S]{0,120}a secret leaves its view/)
    } finally {
      for (const d of [leak, clean, none]) rmSync(d, { recursive: true, force: true })
    }
  })
})
