/**
 * Explain (9b B6, D249): a component's reactive graph as a webview page on qat/ui's tokens and
 * components (the table, the badges: dist/webview, copied by build.mjs) — each state, derived and
 * load, what updates with it, and who reads it, in the editor's light or dark scheme. No script.
 */
export interface ComponentGraph {
  name: string
  line: number
  reactive: { kind: string; name: string; line: number; col: number; readers: { kind: string; target?: string; name?: string; line: number; col: number }[] }[]
}

const esc = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const TONE: Record<string, string> = { state: 'info', derived: 'neutral', load: 'warning', prop: 'neutral' }

/** the page: one table per component (or the one asked for) */
export function explainPage(graph: ComponentGraph[], o: { file: string; component?: string; css: string[]; cspSource: string; dark: boolean }) {
  const shown = o.component ? graph.filter((c) => c.name === o.component) : graph
  const rows = (c: ComponentGraph) =>
    c.reactive
      .map((r) => {
        const readers = r.readers.map((x) => `${esc(x.kind)}${x.target ? ' ' + esc(x.target) : ''}${x.name ? ' <code>' + esc(x.name) + '</code>' : ''} <span class="where">${x.line}:${x.col}</span>`).join('<br>') || '<span class="where">nothing reads it</span>'
        return `<tr><td><code>${esc(r.name)}</code></td><td><span class="ui-badge ui-tone-${TONE[r.kind] ?? 'neutral'}">${esc(r.kind)}</span></td><td class="where">${r.line}:${r.col}</td><td>${readers}</td></tr>`
      })
      .join('')
  const tables = shown
    .map((c) => `<section><h2><code>${esc(c.name)}</code> <span class="where">${esc(o.file.replace(/^.*[\\/]/, ''))}:${c.line}</span></h2>${c.reactive.length ? `<div class="ui-table-wrap"><table class="ui-table"><thead><tr><th scope="col">Name</th><th scope="col">Kind</th><th scope="col">Where</th><th scope="col">Read by</th></tr></thead><tbody>${rows(c)}</tbody></table></div>` : '<p class="where">Nothing reactive: it renders once</p>'}</section>`)
    .join('')
  return `<!doctype html><html lang="en" data-theme="${o.dark ? 'dark' : 'light'}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${o.cspSource}; font-src ${o.cspSource}">${o.css.map((h) => `<link rel="stylesheet" href="${esc(h)}">`).join('')}<title>Explain</title></head><body>${tables || '<p class="where">No component in this file</p>'}</body></html>`
}
