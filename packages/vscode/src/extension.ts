/**
 * VS Code client for `qat lsp`: `.qx` documents go to the Qat language server (TypeScript over the
 * shadow TSX, plus the compiler's diagnostics and fix-its). `.ts`/`.tsx` files see `.qx` imports
 * through `@qat/typescript-plugin` in VS Code's own TypeScript (`typescriptServerPlugins`).
 */
import { isAbsolute, join } from 'node:path'
import * as vscode from 'vscode'
import { LanguageClient, TransportKind, type LanguageClientOptions, type ServerOptions } from 'vscode-languageclient/node'

let client: LanguageClient | undefined

/** the workspace's TypeScript if configured (`typescript.tsdk`), else the one VS Code ships */
function tsdk(): string {
  const configured = vscode.workspace.getConfiguration('typescript').get<string>('tsdk')
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
  if (configured) return isAbsolute(configured) || !folder ? configured : join(folder, configured)
  return join(vscode.env.appRoot, 'extensions', 'node_modules', 'typescript', 'lib')
}

export async function activate(context: vscode.ExtensionContext) {
  // the language server bundled with the extension (build.mjs)
  const module = context.asAbsolutePath('dist/server/server.mjs')
  const server: ServerOptions = {
    run: { module, transport: TransportKind.ipc },
    debug: { module, transport: TransportKind.ipc, options: { execArgv: ['--nolazy', '--inspect=6009'] } },
  }
  const options: LanguageClientOptions = {
    documentSelector: [{ language: 'qat' }],
    initializationOptions: { typescript: { tsdk: tsdk() } },
  }
  client = new LanguageClient('qat', 'Qat', server, options)
  context.subscriptions.push(client)
  await client.start()
}

export function deactivate() {
  return client?.stop()
}
