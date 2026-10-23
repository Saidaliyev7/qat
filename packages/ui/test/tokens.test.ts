// qat/ui's theme (9b B1): generated from design/ui-tokens.js and theme/foundations.js and in step
// with them; every contrast pair of the design passes in both modes; the code palette too.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error -- plain ESM data modules
import { contrast, DARK, LIGHT, PAIRS } from '../../../design/ui-tokens.js'
// @ts-expect-error -- plain ESM data modules
import { CODE } from '../theme/foundations.js'
// @ts-expect-error -- the generator
import { build } from '../scripts/tokens.mjs'

const ui = join(import.meta.dirname, '..')

describe('qat/ui theme', () => {
  it('tokens.css and fonts.css are what the generator writes now (no drift from design/)', async () => {
    const { files, copies } = await build()
    for (const [rel, text] of Object.entries<string>(files)) expect(readFileSync(join(ui, rel), 'utf8'), rel).toBe(text)
    for (const { to, bytes } of copies) expect(readFileSync(to).equals(bytes), to).toBe(true)
  })

  it('every token of ui-tokens.js, light on :root and dark on [data-theme="dark"] and the system scheme', () => {
    const css = readFileSync(join(ui, 'theme/tokens.css'), 'utf8')
    const block = (sel: string) => css.slice(css.indexOf(sel), css.indexOf('}', css.indexOf(sel)))
    for (const [k, v] of Object.entries<string>(LIGHT)) expect(block(':root,\n[data-theme="light"]')).toContain(`--${k}: ${v};`)
    for (const [k, v] of Object.entries<string>(DARK)) {
      expect(block('[data-theme="dark"] {')).toContain(`--${k}: ${v};`)
      expect(block(':root:not([data-theme="light"])')).toContain(`--${k}: ${v};`)
    }
  })

  it('the design’s contrast table passes in both modes (body 4.5:1, text-3 3:1)', () => {
    const fails = (PAIRS as [string, string, string][]).flatMap(([fg, bg, label]) => {
      const need = fg === 'text-3' ? 3 : 4.5
      return [
        ...(contrast(LIGHT[fg], LIGHT[bg]) >= need ? [] : [`light ${label}`]),
        ...(contrast(DARK[fg], DARK[bg]) >= need ? [] : [`dark ${label}`]),
      ]
    })
    expect(fails).toEqual([])
  })

  it('the code palette reads at 4.5:1 on the code background in both modes', () => {
    for (const mode of ['light', 'dark'] as const) {
      const p = CODE[mode]
      for (const k of ['kw', 'str', 'punct', 'state', 'derived', 'load', 'effect', 'error']) expect([mode, k, contrast(p[k], p['code-bg']) >= 4.5]).toEqual([mode, k, true])
    }
  })
})
