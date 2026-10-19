/**
 * A Volar service plugin for what TypeScript does not know about `.qx`: the compiler's own
 * diagnostics and fix-its, and styles (additions §5.1) — completion of class names (`class="…"`,
 * `class:`) and tokens (`var(--…)` in `<style>`), and hover over a class showing its rules.
 */
import type { CodeAction, CompletionItem, Diagnostic as LspDiagnostic, LanguageServicePlugin } from '@volar/language-server'
import { type Diagnostic, type ProjectStyles, indexCSS } from '@qat/compiler'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { globalStylesheets, projectStyles } from './styles'
import { URI } from 'vscode-uri'
import type { QxVirtualCode } from './plugin'

const range = (d: { line: number; col: number; endLine: number; endCol: number }) => ({
  start: { line: d.line - 1, character: d.col - 1 },
  end: { line: d.endLine - 1, character: d.endCol - 1 },
})

export function toLsp(d: Diagnostic): LspDiagnostic {
  return { range: range(d), severity: d.severity === 'error' ? 1 : 2, code: d.code, source: 'qat', message: d.message, data: { fixes: [d.fix, ...(d.fixes ?? [])].filter(Boolean) } }
}

export function createQatServicePlugin(): LanguageServicePlugin {
  return {
    name: 'qat',
    capabilities: {
      diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
      codeActionProvider: { codeActionKinds: ['quickfix'] },
      completionProvider: { triggerCharacters: ['"', "'", ' ', '-', ':'] },
      hoverProvider: true,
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
      const root = (uri: string) => {
        const decoded = context.decodeEmbeddedDocumentUri(URI.parse(uri))
        if (!decoded || decoded[1] !== 'root') return
        const code = context.language.scripts.get(decoded[0])?.generated?.root as QxVirtualCode | undefined
        return code && 'qatDiagnostics' in code ? code : undefined
      }
      return {
        provideDiagnostics: (document) => root(document.uri)?.qatDiagnostics.map(toLsp),
        async provideCompletionItems(document, position) {
          if (!root(document.uri)) return
          const text = document.getText()
          const before = text.slice(0, document.offsetAt(position))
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
        provideHover(document, position) {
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
            for (const r of ix.rules) if (r.selectors.some((sel) => new RegExp('\\.' + word.replace(/[-]/g, '\\-') + '(?![\\w-])').test(sel))) rules.push(`/* ${from} */\n${css.slice(r.start, r.end + 1).trim()}`)
          }
          return rules.length ? { contents: { kind: 'markdown', value: '```css\n' + rules.join('\n\n') + '\n```' } } : undefined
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
