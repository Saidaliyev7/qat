/**
 * A Volar service plugin for what TypeScript does not know about `.qx`: the compiler's own
 * diagnostics and fix-its, and styles (additions §5.1) — completion of class names (`class="…"`,
 * `class:`) and tokens (`var(--…)` in `<style>`), and hover over a class showing its rules; and the
 * reactive impact of each state/derived/load as an inlay hint ("2 derived · 5 nodes · 1 component",
 * additions §6.1, D138) with its readers on hover — on in `.qx`, opt-in for `.tsx`
 * (`qat.inlayHints.tsx`).
 */
import type { CodeAction, CompletionItem, Diagnostic as LspDiagnostic, LanguageServicePlugin } from '@volar/language-server'
import { type ComponentGraph, type Diagnostic, type ProjectStyles, compile, compileRoutes, graphSummary, indexCSS, renderDiagnostic } from '@qatjs/compiler'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { globalStylesheets, projectStyles } from './styles'
import { i18nHints, i18nHover } from './i18n'
import { secretHover } from './secrets'
import { qatCompletions } from './complete'
import { DOCS, card, command, hint } from './cards'
import { URI } from 'vscode-uri'
import { fileURLToPath } from 'node:url'
import type { QxVirtualCode } from './plugin'

/** qat/test's golden index (node_modules/.qat/golden.json: component → its snapshot file, how many states), or nothing */
function goldenIndex(dir: string | undefined): Record<string, { snapshot: string; states: number }> {
  const f = dir && join(dir, 'node_modules/.qat/golden.json')
  try {
    return f && existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {}
  } catch {
    return {}
  }
}

const range = (d: { line: number; col: number; endLine: number; endCol: number }) => ({
  start: { line: d.line - 1, character: d.col - 1 },
  end: { line: d.endLine - 1, character: d.endCol - 1 },
})

/**
 * A compiler diagnostic for the editor (B6): its message as the templates render it — the code and
 * its sentence, then `→` the fix-its — in the editor's language (`az`, else English); its related
 * locations in this document as related information.
 */
/** a document's file path (Volar may hand the URI over encoded once more) */
const pathOf = (uri: string) => {
  // (an embedded document's URI holds the source's file URI, encoded — twice, as the CodeLens provider gets it)
  let d = decodeURIComponent(uri)
  for (let n = 0; n < 3 && /file%3A/i.test(d); n++) d = decodeURIComponent(d)
  const i = d.lastIndexOf('file://')
  return i >= 0 ? fileURLToPath(d.slice(i)) : URI.parse(uri).fsPath
}

export function toLsp(d: Diagnostic, locale = 'en', uri?: string): LspDiagnostic {
  const at = (r: NonNullable<Diagnostic['related']>[number]) => ({ start: { line: r.line - 1, character: r.col - 1 }, end: { line: r.line - 1, character: r.col - 1 } })
  const related = uri ? (d.related ?? []).filter((r) => r.file === d.file).map((r) => ({ location: { uri, range: at(r) }, message: r.message })) : []
  return {
    range: range(d),
    severity: d.severity === 'error' ? 1 : d.severity === 'info' ? 3 : 2,
    code: d.code,
    source: 'qat',
    message: renderDiagnostic(d, locale),
    ...(related.length ? { relatedInformation: related } : {}),
    data: { fixes: [d.fix, ...(d.fixes ?? [])].filter(Boolean) },
  }
}

/**
 * Does `selector` name the class `word`? (`word` is what the pointer is on in `class="…"`: any
 * text — `w-[calc(100%-4px)]`, `sm:p-2` — so every character of it is taken as it is. Put into a
 * RegExp unescaped, a bracket in it threw, and the hover failed.)
 */
export const usesClass = (selector: string, word: string): boolean => new RegExp('\\.' + word.replace(/[^\w]/g, '\\$&') + '(?![\\w-])').test(selector)

/** the app's route patterns (its `src/routes.js` or `.ts`), for `href="…"`; read again when the file changes */
let routesAt: { file: string; mtime: number; paths: string[] } | null = null
export function routePaths(dir: string | undefined): string[] {
  if (!dir) return []
  const file = ['src/routes.js', 'src/routes.ts', 'routes.js', 'routes.ts'].map((f) => join(dir, f)).find((f) => existsSync(f))
  if (!file) return []
  try {
    const mtime = statSync(file).mtimeMs
    if (routesAt?.file !== file || routesAt.mtime !== mtime) routesAt = { file, mtime, paths: compileRoutes(readFileSync(file, 'utf8'), { filename: file }).routes.map((r) => r.path) }
    return routesAt.paths
  } catch {
    return []
  }
}

/** `locale`: the editor's (LSP initialize), for the diagnostics' messages */
export function createQatServicePlugin(locale = 'en'): LanguageServicePlugin {
  return {
    name: 'qat',
    capabilities: {
      diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
      codeActionProvider: { codeActionKinds: ['quickfix'] },
      completionProvider: { triggerCharacters: ['"', "'", ' ', '-', ':'] },
      hoverProvider: true,
      inlayHintProvider: {},
      codeLensProvider: {},
    },
    create(context) {
      // the project's styles, recomputed at most every few seconds
      let cached: { at: number; styles: Promise<ProjectStyles | undefined>; sheets: Map<string, string> } | null = null
      const project = () => {
        const dir = context.env.workspaceFolders[0]?.fsPath
        if (!dir) return null
        if (!cached || Date.now() - cached.at > 3000)
          cached = { at: Date.now(), styles: existsSync(join(dir, 'index.html')) ? projectStyles(dir) : Promise.resolve(undefined), sheets: globalStylesheets(dir) }
        return cached
      }
      /** the document's own <style> */
      const localCss = (text: string) => /<style\b[^>]*>([^]*?)<\/style>/.exec(text)?.[1] ?? ''
      // services see virtual documents: the `.qx` file's root code maps 1:1 onto the source
      /** a document the user wrote: a .qx file's root code, or a plain .ts/.tsx file — not a .qx file's embedded TSX (it would answer twice) */
      const authored = (uri: string) => {
        const decoded = context.decodeEmbeddedDocumentUri(URI.parse(uri))
        return !decoded || decoded[1] === 'root'
      }
      const root = (uri: string) => {
        const decoded = context.decodeEmbeddedDocumentUri(URI.parse(uri))
        if (!decoded || decoded[1] !== 'root') return
        const code = context.language.scripts.get(decoded[0])?.generated?.root as QxVirtualCode | undefined
        return code && 'qatDiagnostics' in code ? code : undefined
      }
      /** the version each document's hints were last asked for (a new one: just edited) */
      const edited = new Map<string, number>()
      // .tsx: compiled here, once per version, only when the user turned the hints on for it
      const tsxGraphs = new Map<string, { version: number; graph: ComponentGraph[] }>()
      const graphOf = async (document: { uri: string; version: number; languageId: string; getText(): string }): Promise<ComponentGraph[] | undefined> => {
        const code = root(document.uri)
        if (code) return code.qatGraph
        if (!/^(typescriptreact|javascriptreact)$/.test(document.languageId) || !/\bfrom ['"]@qatjs\/core['"]/.test(document.getText())) return
        if (!(await context.env.getConfiguration?.<boolean>('qat.inlayHints.tsx'))) return
        const hit = tsxGraphs.get(document.uri)
        if (hit?.version === document.version) return hit.graph
        const graph = compile(document.getText(), { filename: URI.parse(document.uri).fsPath, graph: true }).meta.graph ?? []
        tsxGraphs.set(document.uri, { version: document.version, graph })
        return graph
      }
      /** what updates with it, as the hover's facts */
      const impact = (r: ComponentGraph['reactive'][number]) => {
        const s = graphSummary(r)
        return [s.derived && `${s.derived} derived`, s.nodes && `${s.nodes} node${s.nodes > 1 ? 's' : ''}`, s.components && `${s.components} component${s.components > 1 ? 's' : ''}`, s.effects && `${s.effects} effect${s.effects > 1 ? 's' : ''}`].filter(Boolean).join(' · ') || 'nothing'
      }
      /** the inlay hint (B6's reader count): `· 3 readers` */
      const label = (r: ComponentGraph['reactive'][number]) => hint(r.readers.length ? `${r.readers.length} reader${r.readers.length > 1 ? 's' : ''}` : 'no readers')
      return {
        async provideInlayHints(document, range, token) {
          // hints wait for what the user is waiting on: after an edit, completion runs first (one
          // thread, and a large file's compile is ~80 ms); a newer version cancels this one
          if (edited.get(document.uri) !== document.version) {
            edited.set(document.uri, document.version)
            await new Promise((r) => setTimeout(r, 120))
            if (token?.isCancellationRequested) return
          }
          // @qatjs/core/i18n: after each t('key'), the source locale's text (.qx and .tsx alike)
          const dir = context.env.workspaceFolders[0]?.fsPath
          const words = dir && authored(document.uri) && /\.(qx|tsx|jsx|ts|js)$/.test(URI.parse(document.uri).fsPath)
            ? i18nHints(dir, document.getText())
                .map((h) => ({ position: document.positionAt(h.offset), label: h.label, paddingLeft: true, kind: 2 as const }))
                .filter((h) => h.position.line >= range.start.line && h.position.line <= range.end.line)
            : []
          const graph = await graphOf(document)
          if (!graph) return words.length ? words : undefined
          const from = range.start.line + 1
          const to = range.end.line + 1
          return [
            ...graph.flatMap((c) =>
              c.reactive
                .filter((r) => r.kind !== 'prop' && r.line >= from && r.line <= to)
                .map((r) => ({ position: { line: r.line - 1, character: r.col - 1 + r.name.length }, label: label(r), paddingLeft: true, kind: 1 as const })),
            ),
            ...words,
          ]
        },
        // CodeLens above a component (B6): how many reads its reactive values have, and Explain
        async provideCodeLenses(document) {
          const graph = root(document.uri) ? await graphOf(document) : undefined
          const file = pathOf(document.uri)
          const dir = context.env.workspaceFolders[0]?.fsPath
          const rel = dir ? relative(dir, file).split(sep).join('/') : file
          const golden = goldenIndex(dir)
          return (graph ?? []).flatMap((c) => {
            const n = c.reactive.reduce((a, r) => a + r.readers.length, 0)
            const range = { start: { line: c.line - 1, character: 0 }, end: { line: c.line - 1, character: 0 } }
            const explain = { command: 'qat.explain', arguments: [file, c.name] }
            // (9c B3: the golden states qat/test rendered for it, from node_modules/.qat/golden.json; a link to their snapshots)
            const g = golden[`${rel}#${c.name}`]
            return [
              { range, command: { title: `${n} reader${n === 1 ? '' : 's'}`, ...explain } },
              { range, command: { title: 'explain', ...explain } },
              ...(g ? [{ range, command: { title: `golden states (${g.states})`, command: 'qat.golden', arguments: [g.snapshot, `${rel}#${c.name}`] } }] : []),
            ]
          })
        },
        provideDiagnostics: (document) => root(document.uri)?.qatDiagnostics.map((d) => toLsp(d, locale, document.uri)),
        async provideCompletionItems(document, position) {
          if (!root(document.uri)) return
          const text = document.getText()
          const before = text.slice(0, document.offsetAt(position))
          // what is Qat's own (complete.ts): events, modifiers, bind: targets, blocks, routes
          const own = qatCompletions(before, text.slice(before.length), () => routePaths(context.env.workspaceFolders[0]?.fsPath))
          if (own) {
            const range = { start: document.positionAt(before.length - own.replace), end: position }
            return { isIncomplete: false, items: own.items.map((i) => ({ ...i, filterText: i.label, textEdit: { range, newText: i.insertText ?? i.label } })) }
          }
          const inStyle = before.lastIndexOf('<style') > before.lastIndexOf('</style>')
          const local = indexCSS(localCss(text))
          const styles = await project()?.styles
          let items: CompletionItem[] = []
          if (inStyle && /var\(\s*-{0,2}[\w-]*$/.test(before))
            items = [...new Set([...local.vars, ...(styles?.vars ?? [])])].map((v) => ({ label: v, kind: 6 /* Variable */, detail: 'CSS token' }))
          else if (!inStyle && (/\bclass=["'][^"']*$/.test(before) || /\bclass:[\w-]*$/.test(before)))
            items = [...new Set([...local.classes, ...(styles?.classes ?? [])])].map((c) => ({ label: c, kind: 7 /* Class */, detail: local.classes.has(c) ? 'this file' : 'global stylesheet' }))
          return items.length ? { isIncomplete: false, items } : undefined
        },
        async provideHover(document, position) {
          // a t('key'): every locale's text, linked to its catalog line
          const dir = context.env.workspaceFolders[0]?.fsPath
          const message = dir && authored(document.uri) ? i18nHover(dir, document.getText(), document.offsetAt(position)) : null
          if (message) return { contents: { kind: 'markdown', value: message.markdown } }
          // a secret (13.1): where it came from, never its value
          const locked = dir && authored(document.uri) ? secretHover(dir, pathOf(document.uri), document.getText(), document.offsetAt(position)) : null
          if (locked) return { contents: { kind: 'markdown', value: locked } }
          // a state/derived/load name where it is declared: what reads it, and where
          const graph = await graphOf(document)
          for (const c of graph ?? [])
            for (const r of c.reactive)
              if (r.kind !== 'prop' && r.line === position.line + 1 && position.character >= r.col - 1 && position.character <= r.col - 1 + r.name.length) {
                // (the templates' hover card, B6: the name, what updates with it and each reader in a table, Explain · Docs)
                const what = (x: (typeof r.readers)[number]) => `${x.kind}${x.target ? ' ' + x.target : ''}${x.name ? ' ' + x.name : ''}${x.kind === 'handler' ? ' (when it runs)' : x.kind === 'setup' ? ' (once)' : ''}`
                const rows: [string, string][] = [['updates', impact(r)], ...r.readers.map((x): [string, string] => [what(x), `line ${x.line}`])]
                const file = pathOf(document.uri)
                return { contents: { kind: 'markdown', value: card({ name: r.name, kind: r.kind, table: { head: ['Read by', 'Where'], rows }, links: [['Explain', command('qat.explain', [file, c.name])], ['Docs', DOCS + 'reactivity.md']] }) } }
              }
          if (!root(document.uri)) return
          const text = document.getText()
          const at = document.offsetAt(position)
          // a class token inside class="…"
          const attr = /\bclass=["']([^"']*)$/.exec(text.slice(0, at))
          if (!attr) return
          const word = (attr[1].split(/\s/).pop() ?? '') + (/^[\w-]*/.exec(text.slice(at))?.[0] ?? '')
          if (!word) return
          const rules: string[] = []
          const sheets = [['this file', localCss(text)], ...[...(project()?.sheets ?? new Map())].map(([f, c]) => [f.replace(/^.*\//, ''), c])]
          for (const [from, css] of sheets) {
            const ix = indexCSS(css)
            for (const r of ix.rules) if (r.selectors.some((sel) => usesClass(sel, word))) rules.push(`/* ${from} */\n${css.slice(r.start, r.end + 1).trim()}`)
          }
          // (the templates' hover card, B6: the class, where it is defined, its rules as the one code block)
          return rules.length ? { contents: { kind: 'markdown', value: card({ name: '.' + word, kind: 'class', table: { head: ['Defined in', 'Rules'], rows: [...new Set(rules.map((r) => r.slice(3, r.indexOf(' */'))))].map((f): [string, string] => [f, String(rules.filter((r) => r.startsWith(`/* ${f} */`)).length)]) }, code: { lang: 'css', text: rules.join('\n\n') }, links: [['Docs', DOCS + 'styling.md']] }) } } : undefined
        },
        provideCodeActions(document, _range, ctx) {
          const out: CodeAction[] = []
          for (const d of ctx.diagnostics) {
            if (d.source !== 'qat') continue
            for (const fix of (d.data as { fixes?: Diagnostic['fix'][] } | undefined)?.fixes ?? []) {
              if (!fix) continue
              out.push({
                title: fix.message,
                kind: 'quickfix',
                diagnostics: [d],
                edit: { changes: { [document.uri]: fix.edits.map((e) => ({ range: range(e), newText: e.text })) } },
              })
            }
          }
          return out
        },
      }
    },
  }
}
