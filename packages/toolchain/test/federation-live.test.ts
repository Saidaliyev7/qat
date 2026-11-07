// @qatjs/federate/live's build side (Phase 12 A2, D311): the inline boot keeps the shell's `pin`
// for it, and a remote's live variants point at the running build's files by their hashed names
// (a remote's chunks import each other by them), else at the variant beside.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bootHTML } from '../src/federation.js'
import { liveVariants } from '../src/versions.js'

describe('federation, live', () => {
  it('the inline boot keeps `pin` before federate() runs', () => {
    const html = bootHTML('<html><head></head><body><script type="module" src="/src/main.js"></script></body></html>', { code: 'var __qatFederate={}', options: { name: 'shell', remotes: {}, pin: ['payments'] } })
    expect(html).toContain('(function(o){globalThis.__qat_federation_pin=o.pin;return __qatFederate.federate(o)')
    expect(html).toContain('"pin":["payments"]')
  })

  it("a remote's variants: an unchanged import by its hashed name is the running build's file; a changed one, its variant", () => {
    const out = mkdtempSync(join(tmpdir(), 'qat-fed-live-'))
    try {
      mkdirSync(join(out, 'assets'))
      writeFileSync(join(out, 'assets/routes-NEWNEW11.js'), 'import"./federate-SAMESAME.js";const p=()=>import("./checkout-NEWNEW22.js")')
      writeFileSync(join(out, 'assets/checkout-NEWNEW22.js'), 'import{t}from"./federate-SAMESAME.js"')
      const written: Record<string, string> = {}
      const r = liveVariants({ outDir: out, own: ['assets/routes-NEWNEW11.js', 'assets/checkout-NEWNEW22.js', 'assets/federate-SAMESAME.js'], earlier: [{ id: 'aaaaaaaaaaaa', chunks: ['assets/routes-OLDOLD11.js', 'assets/checkout-OLDOLD22.js', 'assets/federate-SAMESAME.js'] }], write: (p, d) => (written[p] = d) })
      expect(r).toEqual({ aaaaaaaaaaaa: ['assets/live/aaaaaaaaaaaa/checkout-NEWNEW22.js', 'assets/live/aaaaaaaaaaaa/routes-NEWNEW11.js'] })
      expect(written['assets/live/aaaaaaaaaaaa/routes-NEWNEW11.js']).toBe('import"../../federate-SAMESAME.js";const p=()=>import("./checkout-NEWNEW22.js")')
      expect(written['assets/live/aaaaaaaaaaaa/checkout-NEWNEW22.js']).toBe('import{t}from"../../federate-SAMESAME.js"')
    } finally {
      rmSync(out, { recursive: true, force: true })
    }
  })
})
