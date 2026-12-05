/**
 * The `.qx` language server (`qatjs lsp`): the TypeScript language service over the shadow TSX
 * (completion, hover, diagnostics, navigation, rename, …) plus the compiler's own diagnostics.
 */
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { createConnection, createServer, createTypeScriptProject, loadTsdkByPath } from '@volar/language-server/node.js'
import { create as createTypeScriptServices } from 'volar-service-typescript'
import { createQatLanguagePlugin } from './plugin'
import { createQatServicePlugin } from './service'
import { qatCompletions } from './complete'
import { letThrough, plain } from './plain'
import type { LanguageServicePlugin } from '@volar/language-server'
import { URI } from 'vscode-uri'
import { compile } from '@qatjs/compiler'
import { readFileSync } from 'node:fs'
import ts from './ts'

const connection = createConnection()
const server = createServer(connection)

connection.listen()

connection.onInitialize((params) => {
  // the editor's TypeScript (`initializationOptions.typescript.tsdk`), else the project's
  const tsdk: string | undefined = params.initializationOptions?.typescript?.tsdk
  // (an editor TypeScript 7 tsdk is native: no library to load, so the project's or ours)
  const { typescript, diagnosticMessages } = tsdk && existsSync(join(tsdk, 'typescript.js')) ? loadTsdkByPath(tsdk, params.locale) : { typescript: projectTypeScript(), diagnosticMessages: undefined }
  return server.initialize(
    params,
    createTypeScriptProject(typescript, diagnosticMessages, ({ uriConverter }) => ({ languagePlugins: [createQatLanguagePlugin(uriConverter.asFileName)] })),
    [...createTypeScriptServices(typescript).map(ownNames), createQatServicePlugin(params.locale)],
  )
})

/**
 * TypeScript's completions over a `.qx` file's shadow TSX, without what is not the user's to write
 * (D345): the names the shadow itself uses (`__qx_u`, `__qx_ret`, … — they led every list), and
 * everything where Qat's own syntax stands (after `on:`, `|`, `bind:`, `{/`: a thousand globals
 * were offered there; complete.ts answers instead).
 */
function ownNames(plugin: LanguageServicePlugin): LanguageServicePlugin {
  return {
    ...plugin,
    create(context) {
      const instance = plugin.create(context)
      const provide = instance.provideCompletionItems
      if (provide)
        instance.provideCompletionItems = async (document, position, ...rest) => {
          const decoded = context.decodeEmbeddedDocumentUri(URI.parse(document.uri))
          const script = decoded && context.language.scripts.get(decoded[0])
          const code = script?.generated?.embeddedCodes.get(decoded![1])
          if (script && code && script.languageId === 'qat') {
            const text = script.snapshot.getText(0, script.snapshot.getLength())
            for (const [offset] of context.language.maps.get(code, script).toSourceLocation(document.offsetAt(position)))
              if (qatCompletions(text.slice(0, offset), text.slice(offset), () => ['/'])?.alone) return undefined
          }
          const list = await provide.call(instance, document, position, ...rest)
          if (list && decoded) list.items = list.items.filter((i) => !/^(__qx_|_qstat$)/.test(i.label))
          return list
        }
      // a block left open or closed wrongly: the shadow TSX is then not the file's program, and
      // TypeScript's errors over it ("Cannot find name 'div'", "Left side of comma operator…") say
      // nothing of the file — the compiler's one diagnostic does
      for (const key of ['provideDiagnostics', 'provideSemanticDiagnostics']) {
        const diagnose = (instance as any)[key] as ((document: { uri: string }, ...rest: any[]) => any) | undefined
        if (diagnose)
          (instance as any)[key] = async (document: { uri: string }, ...rest: any[]) => {
            const decoded = context.decodeEmbeddedDocumentUri(URI.parse(document.uri))
            const root = decoded && (context.language.scripts.get(decoded[0])?.generated?.root as { qatDiagnostics?: { code: string; severity: string }[] } | undefined)
            if (root?.qatDiagnostics?.some((d) => d.severity === 'error' && /^QX-BLOCK-/.test(d.code))) return []
            // (a link to no route, said as `qatjs check` says it — TypeScript's text for it is the
            // type of every route, and the fact nowhere in it: D338 left the editor with that, D351)
            const found = await diagnose.call(instance, document, ...rest)
            if (!Array.isArray(found)) return found
            // (and what `qatjs check` lets through: a string that is not a literal — D374)
            const kept = found.filter((d) => !(typeof d?.code === 'number' && typeof d.message === 'string' && letThrough(d.code, d.message)))
            for (const d of kept) if (typeof d?.code === 'number' && typeof d.message === 'string') d.message = plain(d.code, d.message)
            return kept
          }
      }
      return instance
    },
  }
}

// Explain (B6): a file's components and their reactive graph, for the extension's webview
connection.onRequest('qat/explain', ({ file }: { file: string }) => {
  try {
    return compile(readFileSync(file, 'utf8'), { filename: file, graph: true }).meta.graph ?? []
  } catch {
    return []
  }
})

connection.onInitialized(server.initialized)
connection.onShutdown(server.shutdown)

/** the workspace's TypeScript when it has the classic API (5.x–6.x), else this package's (ts.ts; TypeScript 7 has none) */
function projectTypeScript(): typeof import('typescript') {
  try {
    const own = createRequire(process.cwd() + '/')('typescript')
    if (typeof own.createProgram === 'function') return own
  } catch {}
  return ts
}
