// qat/ui's custom-elements.json (9b B2): the whole set as the standard manifest, in step with the
// components; each component's own props, events and slots.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error -- the generator
import { build } from '../scripts/elements.mjs'

const ui = join(import.meta.dirname, '..')

describe('custom-elements.json', () => {
  it('is what the generator writes now (no drift from the components)', async () => {
    expect(readFileSync(join(ui, 'custom-elements.json'), 'utf8')).toBe(await build())
  })
  it('each exported component, its own events (two in one file stay apart), props of an intersection type', () => {
    const m = JSON.parse(readFileSync(join(ui, 'custom-elements.json'), 'utf8'))
    const el = (tag: string) => m.modules.flatMap((x: any) => x.declarations).find((d: any) => d.tagName === tag)
    expect(el('ui-confirm').events.map((e: any) => e.name)).toEqual(['update:open', 'confirm', 'cancel'])
    expect(el('ui-dialog').events.map((e: any) => e.name)).toEqual(['update:open', 'close'])
    // (a string, number or boolean prop is an attribute too; a node, like a label, a property only)
    expect(el('ui-text-field').attributes.map((a: any) => a.name)).toEqual(expect.arrayContaining(['required', 'value', 'max-length', 'clearable']))
    expect(el('ui-text-field').members.map((a: any) => a.name)).toEqual(expect.arrayContaining(['label', 'help', 'error']))
    expect(el('ui-menu').members.map((a: any) => a.name)).toEqual(expect.arrayContaining(['label', 'items', 'ariaLabel']))
    // (one element per exported component of every .qx)
    const components = readdirSync(join(ui, 'components'), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.qx') && !f.startsWith('_') && /[\\/]/.test(f)) // (a folder's: `\\` on Windows, 14 D)
    const exported = components.flatMap((f) => [...readFileSync(join(ui, 'components', f), 'utf8').matchAll(/^export (?:default )?function ([A-Z]\w*)/gm)])
    expect(m.modules.flatMap((x: any) => x.exports).filter((e: any) => e.kind === 'custom-element-definition').length).toBe(exported.length)
  })
})
