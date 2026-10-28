// The diagnostics' templates (9b B6, D249), held as a lint over the registry: every code has its one
// sentence and its fix line in English and in Azerbaijani, with the same placeholders, in sentence
// case, without a final period, an exclamation mark or an "error:" prefix; and every code's rendered
// message, in both locales, is a snapshot (a change to one is a reviewed change).
import { describe, expect, it } from 'vitest'
import { DIAGNOSTICS, render, type Diagnostic } from '../src/diagnostics'
import { AZ } from '../src/messages-az'

const codes = Object.keys(DIAGNOSTICS).sort()
const holes = (t: string) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((k) => !['if', 'for', 'switch', 'try'].includes(k))
/** the text outside `code` and quotes, where the sentence rules apply */
const prose = (t: string) => t.replace(/`[^`]*`/g, '``').replace(/"[^"]*"/g, '""').replace(/'[^']*'/g, "''")

describe('the diagnostics registry: templates', () => {
  it.each(codes)('%s: an English sentence and fix line, an Azerbaijani one of each, the same placeholders', (code) => {
    const [, en, fix] = DIAGNOSTICS[code]
    expect(en.trim(), 'message').not.toBe('')
    expect(fix.trim(), 'fix line').not.toBe('')
    expect(AZ[code], 'az entry').toBeDefined()
    const [az, azFix] = AZ[code]
    expect(az.trim()).not.toBe('')
    expect(azFix.trim()).not.toBe('')
    expect(new Set(holes(az))).toEqual(new Set(holes(en)))
    for (const k of holes(azFix)) expect([...holes(en), ...holes(fix)]).toContain(k)
  })

  it.each(codes)('%s: one sentence, sentence case, no final period, no exclamation mark, no "error:"', (code) => {
    const [, en, fix] = DIAGNOSTICS[code]
    const [az, azFix] = AZ[code]
    for (const t of [en, fix, az, azFix]) {
      expect(t, t).not.toMatch(/!/)
      expect(t, t).not.toMatch(/^(error|warning|info)\b:?/i)
      expect(t, t).not.toMatch(/\.\s*$/)
      // (sentence case: no lowercase letter first — a placeholder, a code or a tag may open it)
      expect(t, t).not.toMatch(/^[a-zəöüğışç]/)
      // (one sentence: no full stop followed by a new sentence, outside code and quotes)
      expect(prose(t), t).not.toMatch(/[.?]\s+[A-ZƏÖÜĞIŞÇ]/)
    }
    // (a location is a related location, never written in)
    expect(en).not.toMatch(/\{line\}:\{col\}|\(in \{file\}\)/)
  })
})

describe('the rendered message: line 1 the code and its sentence, line 2 → the fix-its', () => {
  /** a diagnostic of `code` with each placeholder filled by its name */
  const sample = (code: string): Diagnostic => {
    const args = Object.fromEntries([...holes(DIAGNOSTICS[code][1]), ...holes(DIAGNOSTICS[code][2])].map((k) => [k, `‹${k}›`]))
    return { file: 'a.qx', line: 1, col: 1, endLine: 1, endCol: 2, code, severity: DIAGNOSTICS[code][0], message: '', start: 0, end: 1, args }
  }
  it('every code, in English and in Azerbaijani', () => {
    const all = codes.map((c) => `${render(sample(c), 'en')}\n${render(sample(c), 'az')}`).join('\n\n')
    expect(all).toMatchSnapshot()
  })
  it('a fix-it of its own comes first in English; az keeps its catalog line', () => {
    const d = { ...sample('QX-EVENT-UNDEBOUNCED'), args: { event: 'input', what: 'starts a request' }, fix: { message: 'add |debounce:300', edits: [] } }
    expect(render(d, 'en')).toBe('QX-EVENT-UNDEBOUNCED This on:input handler starts a request on every keystroke, and the framework never debounces on its own\n→ Add |debounce:300')
    expect(render(d, 'az')).toBe('QX-EVENT-UNDEBOUNCED Bu on:input handler-i hər düymə basılışında işləyir (starts a request), freymvork isə özü debounce etmir\n→ |debounce:<ms> əlavə edin')
  })
})
