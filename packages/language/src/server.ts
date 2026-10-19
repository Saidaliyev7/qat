/**
 * The `.qx` language server (`qat lsp`): the TypeScript language service over the shadow TSX
 * (completion, hover, diagnostics, navigation, rename, …) plus the compiler's own diagnostics.
 */
import { createRequire } from 'node:module'
import { createConnection, createServer, createTypeScriptProject, loadTsdkByPath } from '@volar/language-server/node.js'
import { create as createTypeScriptServices } from 'volar-service-typescript'
import { createQatLanguagePlugin } from './plugin'
import { createQatServicePlugin } from './service'

const connection = createConnection()
const server = createServer(connection)

connection.listen()

connection.onInitialize((params) => {
  // the editor's TypeScript (`initializationOptions.typescript.tsdk`), else the project's
  const tsdk: string | undefined = params.initializationOptions?.typescript?.tsdk
  const { typescript, diagnosticMessages } = tsdk ? loadTsdkByPath(tsdk, params.locale) : { typescript: projectTypeScript(), diagnosticMessages: undefined }
  return server.initialize(
    params,
    createTypeScriptProject(typescript, diagnosticMessages, ({ uriConverter }) => ({ languagePlugins: [createQatLanguagePlugin(uriConverter.asFileName)] })),
    [...createTypeScriptServices(typescript), createQatServicePlugin()],
  )
})

connection.onInitialized(server.initialized)
connection.onShutdown(server.shutdown)

function projectTypeScript(): typeof import('typescript') {
  try {
    return createRequire(process.cwd() + '/')('typescript')
  } catch {
    return createRequire(import.meta.url)('typescript')
  }
}
