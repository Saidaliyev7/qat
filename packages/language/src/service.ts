/** A Volar service plugin for the compiler's own diagnostics (syntax, macros, lints) and their fix-its. */
import type { CodeAction, Diagnostic as LspDiagnostic, LanguageServicePlugin } from '@volar/language-server'
import type { Diagnostic } from '@qat/compiler'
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
    },
    create(context) {
      // services see virtual documents: the `.qx` file's root code maps 1:1 onto the source
      const root = (uri: string) => {
        const decoded = context.decodeEmbeddedDocumentUri(URI.parse(uri))
        if (!decoded || decoded[1] !== 'root') return
        const code = context.language.scripts.get(decoded[0])?.generated?.root as QxVirtualCode | undefined
        return code && 'qatDiagnostics' in code ? code : undefined
      }
      return {
        provideDiagnostics: (document) => root(document.uri)?.qatDiagnostics.map(toLsp),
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
