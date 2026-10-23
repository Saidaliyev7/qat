// Additions §5.1 on a project: global stylesheets from index.html and the entry, Tailwind detected
// from the project and its utilities resolved by Tailwind's own compiler.
import { describe, expect, it } from 'vitest'
import { checkAll, globalStylesheets } from '../src'

const dir = process.cwd() + '/packages/language/test/fixtures/tailwind/'
const ds = (await checkAll(dir)).filter((d) => d.code.startsWith('QX-'))

describe('styles of a Tailwind project', () => {
  it('finds the global stylesheets: linked, imported by the entry (not component-scoped ones)', () => {
    // (native paths: compared in POSIX form)
    expect([...globalStylesheets(dir).keys()].map((f) => f.slice(dir.length).replaceAll('\\', '/'))).toEqual(['src/base.css', 'src/app.css'])
  })
  it('utilities, project classes and tokens are known; a typo and an unknown token are reported', () => {
    expect(ds.map((d) => `${d.code} ${d.line}:${d.col} ${d.fix?.edits[0].text ?? ''}`.trim())).toEqual([
      'QX-CLASS-UNKNOWN 2:72', // not-global: only component-scoped CSS defines it
      'QX-CLASS-UNKNOWN 2:83 flex',
      'QX-TOKEN-UNKNOWN 7:67', // --nope (Tailwind's --color-blue-600 is a theme token)
    ])
  })
})
