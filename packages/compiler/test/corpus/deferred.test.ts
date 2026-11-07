// @vitest-environment happy-dom
// Corpus: 10b B1, D284 — an imported component `qatjs compress` deferred (the plan's `deferred`: it
// renders only in a closed {if}) is loaded on first render: no static import of its module, and the
// component once the module is here — props live, events through, nothing before it arrives.
import { describe, expect, it } from 'vitest'
import { compile } from '../../src/index'
import { app, qx } from '../harness'

const PANEL = `export default function Panel(props) {\n  return <p class="panel" on:click={() => props.onpick?.(props.label)}>{props.label}</p>\n}\n`
const MENU = `import Panel from './panel.qx'\nexport default function Menu() {\n  let open = state(false)\n  let label = state('tea')\n  let picked = state('')\n  return (\n    <div>\n      <button class="open" on:click={() => (open = !open)}>menu</button>\n      <button class="rename" on:click={() => (label = 'milk')}>rename</button>\n      {if (open)}\n        <Panel label={label} onpick={(v) => (picked = v)} />\n      {/if}\n      <span class="picked">{picked}</span>\n    </div>\n  )\n}\n`
const tick = () => new Promise((r) => setTimeout(r, 30))

describe('a deferred import (10b B1)', () => {
  it('leaves the module: a loader imports it on first render', () => {
    const code = qx(MENU, { deferred: ['Panel'] }).code
    expect(code).not.toMatch(/^import Panel/m)
    expect(code).toContain(`import('./panel.qx')`)
    expect(compile(MENU, { filename: 'menu.qx', deferred: ['Panel'] }).meta.deferred).toEqual(['Panel'])
  })
  it('renders once its module is here; props stay live, events reach the parent', async () => {
    const t = await app({ 'menu.qx': MENU, 'panel.qx': PANEL }, {}, { deferred: ['Panel'] })
    expect(t.q('.panel')).toBeNull()
    ;(t.q('.open') as HTMLElement).click()
    await tick()
    expect(t.q('.panel')!.textContent).toBe('tea')
    ;(t.q('.rename') as HTMLElement).click()
    expect(t.q('.panel')!.textContent).toBe('milk')
    ;(t.q('.panel') as HTMLElement).click()
    expect(t.q('.picked')!.textContent).toBe('milk')
    // (closed and opened again: the module is loaded once, the component made anew)
    ;(t.q('.open') as HTMLElement).click()
    expect(t.q('.panel')).toBeNull()
    ;(t.q('.open') as HTMLElement).click()
    await tick()
    expect(t.q('.panel')!.textContent).toBe('milk')
  })
  it('is not deferred where it is also used as a value, or in .tsx', () => {
    expect(qx(MENU.replace('return (', 'const P = Panel\n  return ('), { deferred: ['Panel'] }).code).toMatch(/^import Panel/m)
  })
})
