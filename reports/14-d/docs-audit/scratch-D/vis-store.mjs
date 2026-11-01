// datagrid.md:54 `visibility({ hidden: prefs.hidden })` in .qx compiles to `u(prefs).hidden`: what is it?
import { pkg } from './setup.mjs'
const { store } = await import(pkg('store/dist/index.js'))
const { u } = await import(pkg('qat/dist/index.js'))
const prefs = store({ name: 'prefs', state: { hidden: [] }, persist: 'local' })
const h = u(prefs).hidden
console.log('u(prefs).hidden is', Array.isArray(h) ? 'an array (the value)' : typeof h, '; typeof === function:', typeof h === 'function')
try { h() } catch (e) { console.log('visibility would call hidden():', e.message) }
console.log('in .ts, prefs.hidden is a signal:', typeof prefs.hidden === 'function' && typeof prefs.hidden.set === 'function')
