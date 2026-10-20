// The corpus: .qx files already in canonical style. Formatting gives each one back byte for byte,
// and each compiles without errors.
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { errors, format } from './helpers'

const dir = new URL('./corpus/', import.meta.url)
const files = readdirSync(dir).filter((f) => f.endsWith('.qx')).sort()

describe('corpus', () => {
  it('has at least 60 files', () => {
    expect(files.length).toBeGreaterThanOrEqual(60)
  })
  for (const f of files) {
    it(`${f} round-trips unchanged and compiles`, async () => {
      const src = readFileSync(new URL(f, dir), 'utf8')
      expect(await format(src)).toBe(src)
      expect(errors(src)).toEqual([])
    })
  }
})
