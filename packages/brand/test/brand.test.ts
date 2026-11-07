// @qatjs/brand (9b B1): the SVGs and signal.css are what the build writes from design/ now; the PNGs
// have their sizes; the mark is the design's three bands; the signal stops for reduced motion.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error -- the generator
import { build } from '../scripts/build.mjs'

const brand = join(import.meta.dirname, '..')
const size = (f: string) => {
  const b = readFileSync(join(brand, f))
  return [b.readUInt32BE(16), b.readUInt32BE(20)]
}

describe('@qatjs/brand', () => {
  it('every SVG and signal.css is what the build writes from design/ (no drift)', () => {
    for (const [rel, text] of Object.entries<string>(build())) expect(readFileSync(join(brand, rel), 'utf8'), rel).toBe(text)
  })
  it('the PNGs: favicons 16/32/180/512, extension 128/256, social 1200×630', () => {
    expect(['favicon-16', 'favicon-32', 'apple-touch-icon-180', 'favicon-512', 'extension-128', 'extension-256', 'social-1200x630'].map((f) => size(`png/${f}.png`))).toEqual([
      [16, 16], [32, 32], [180, 180], [512, 512], [128, 128], [256, 256], [1200, 630],
    ])
  })
  it('the mark is the design’s three bands; the signal runs once and not under reduced motion', () => {
    const mark = readFileSync(join(brand, 'svg/mark-bands.svg'), 'utf8')
    expect(mark.match(/<path /g)).toHaveLength(3)
    expect(readFileSync(join(brand, '../../design/svg/v2/qat-mark.svg'), 'utf8')).toContain(mark.match(/d="([^"]+)"/g)!.map((d) => d.slice(3, -1)).join(''))
    const css = readFileSync(join(brand, 'signal.css'), 'utf8')
    expect(css).toMatch(/animation: qat-signal 320ms ease-out 1 both/)
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ \.qat-signal path \{ animation: none \} \}/)
  })
})
