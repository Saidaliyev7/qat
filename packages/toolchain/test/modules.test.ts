// Package entries for the dev import map: what real packages put in exports/module/browser/main.
import { describe, expect, it } from 'vitest'
import { entriesOf } from '../src/modules.js'

describe('entriesOf', () => {
  it('exports: conditions (browser > import > module > default), arrays, subpaths; no types, no patterns', () => {
    expect(entriesOf({ exports: { '.': { types: './a.d.ts', import: './a.mjs', require: './a.cjs' }, './b': ['./b.js'], './c/*': './c/*.js', './d': './d.d.ts' } })).toEqual({ '.': './a.mjs', './b': './b.js' })
    expect(entriesOf({ exports: { browser: './x.browser.js', default: './x.js' } })).toEqual({ '.': './x.browser.js' })
  })
  it('without exports: module, then browser, then main — a browser field that maps files is not an entry', () => {
    expect(entriesOf({ module: './m.js', main: './c.js' })).toEqual({ '.': './m.js' })
    expect(entriesOf({ browser: { './node.js': './browser.js' }, main: './index.js' })).toEqual({ '.': './index.js' })
    expect(entriesOf({})).toEqual({ '.': 'index.js' })
    expect(entriesOf({ main: '' })).toEqual({ '.': 'index.js' })
    expect(entriesOf({ exports: { '.': './a.js', './helpers/': './helpers/' } })).toEqual({ '.': './a.js' })
  })
})
