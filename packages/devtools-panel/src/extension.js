// SPDX-License-Identifier: MIT
// The browser extension's DevTools panel page: the same panel as the drawer, over the extension
// bridge (inspectedWindow.eval). The agent is injected into the page by the extension's content
// script (extension/manifest.json: MAIN world, document_start), before the app's modules.
import { extensionBridge } from './bridge.js'
import { mountPanel } from './panel.js'

const chrome = /** @type {any} */ (globalThis).chrome
const host = /** @type {HTMLElement} */ (document.getElementById('panel'))
let panel = mountPanel(host, extensionBridge(chrome))
// the Elements panel's selection is the element Explain shows
chrome.devtools.panels.elements.onSelectionChanged.addListener(() => panel.explain(null))
// a navigation of the inspected page: a new agent, a new panel
chrome.devtools.network.onNavigated.addListener(() => {
  panel.destroy()
  host.replaceChildren()
  panel = mountPanel(host, extensionBridge(chrome))
})
