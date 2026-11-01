// happy-dom globals for running dist modules in node; import first.
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
export const root = resolve(new URL('../../../../', import.meta.url).pathname)
const { Window } = await import(pathToFileURL(resolve(root, 'node_modules/happy-dom/lib/index.js')).href)
export const win = new Window({ url: 'http://localhost/' })
for (const k of Object.getOwnPropertyNames(win)) {
  if (k in globalThis) continue
  try { globalThis[k] = win[k] } catch {}
}
for (const k of ['window', 'document', 'location', 'history', 'navigator', 'localStorage', 'sessionStorage', 'customElements', 'HTMLElement', 'Node', 'Event', 'CustomEvent', 'MouseEvent', 'KeyboardEvent', 'InputEvent', 'requestAnimationFrame', 'getComputedStyle', 'scrollTo'])
  try { globalThis[k] = win[k] } catch {}
globalThis.window = win
export const pkg = (p) => pathToFileURL(resolve(root, 'packages', p)).href
