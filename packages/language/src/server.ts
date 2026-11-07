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
    [...createTypeScriptServices(typescript), createQatServicePlugin(params.locale)],
  )
})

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
