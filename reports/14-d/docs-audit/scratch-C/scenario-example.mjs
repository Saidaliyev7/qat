// docs/collaboration.md:242-274 — the scenario Orders page: Try → Compare, diff, commit
import { qx, tick, lib } from './harness.mjs'
const { render } = await lib('qat')
const src = (await import('node:fs')).readFileSync(new URL('../../../../docs/collaboration.md', import.meta.url), 'utf8')
const block = src.slice(src.indexOf('// src/pages/orders.qx'), src.indexOf('```', src.indexOf('// src/pages/orders.qx')))
const calls = []
globalThis.__calls = calls
const m = await qx({
  'api.js': `export const setStatus = async (id, s) => (globalThis.__calls.push([id, s]), { ok: true })`,
  'orders.qx': block.replace("'../api.js'", "'./api.js'"),
})
const el = document.createElement('div')
document.body.append(el)
render(() => m['orders.qx'].default({ data: [{ id: '10479', status: 'Packed' }, { id: '10480', status: 'Packed' }] }), el)
console.log('t0:', el.textContent)
el.querySelector('button').click()
await tick()
console.log('after Try:', el.textContent, '| calls', calls.length)
const commit = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Commit')
commit.click()
await tick(5)
console.log('after Commit:', el.textContent, '| calls', JSON.stringify(calls))
