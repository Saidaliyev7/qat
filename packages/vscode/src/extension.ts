/**
 * VS Code client for `qatjs lsp`: `.qx` documents go to the Qat language server (TypeScript over the
 * shadow TSX, plus the compiler's diagnostics and fix-its). `.ts`/`.tsx` files see `.qx` imports
 * through `@qatjs/typescript-plugin` in VS Code's own TypeScript (`typescriptServerPlugins`).
 *
 * The editor surface (9b B6, D249), beside what the server sends:
 * - decorations: `state`, `derived`, `load`, `effect` and errors in the docs' concept colours, weight
 *   500, light and dark — the macros and the names they declare, wherever read (decorations.ts);
 *   gutter marks for an island's page and an invariant; each category can be switched off;
 * - CodeLens above a route of routes.js: `mode · chunk size · budget` (dist/report.json, after a build);
 *   above a component, from the server: `n readers · explain`;
 * - Explain (`qat.explain`): a webview of the component's reactive graph on qat/ui's tokens.
 */
import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import * as vscode from 'vscode'
import { LanguageClient, TransportKind, type LanguageClientOptions, type ServerOptions } from 'vscode-languageclient/node'
import { CATEGORIES, decorate, type Category } from './decorations'
import { explainPage, type ComponentGraph } from './explain'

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
    // (a hover card's footer links run the extension's commands: Explain)
    markdown: { isTrusted: true },
  }
  client = new LanguageClient('qat', 'Qat', server, options)
  context.subscriptions.push(client)

  // ---------------------------------------------------------------- decorations
  const types = new Map<Category, vscode.TextEditorDecorationType>()
  for (const c of CATEGORIES)
    types.set(
      c.id,
      vscode.window.createTextEditorDecorationType(
        c.gutter
          ? { gutterIconPath: context.asAbsolutePath(`images/gutter-${c.id}.svg`), gutterIconSize: 'contain', overviewRulerColor: c.light, overviewRulerLane: vscode.OverviewRulerLane.Left }
          : { fontWeight: '500', light: { color: c.light }, dark: { color: c.dark } },
      ),
    )
  const enabled = (c: Category) => vscode.workspace.getConfiguration('qat.decorations').get<boolean>(c, true)
  const paint = (editor: vscode.TextEditor | undefined) => {
    if (!editor || editor.document.languageId !== 'qat') return
    const text = editor.document.getText()
    // (the rules the explorer cannot drive: the language server's QX-INVARIANT-UNMODELED)
    const unmodeled = vscode.languages.getDiagnostics(editor.document.uri).filter((d) => String(typeof d.code === 'object' ? d.code.value : d.code) === 'QX-INVARIANT-UNMODELED').map((d) => editor.document.offsetAt(d.range.start))
    const found = decorate(text, islandPages().has(editor.document.uri.fsPath), unmodeled)
    for (const c of CATEGORIES) {
      const ranges = enabled(c.id) ? found[c.id].map(([a, b]) => new vscode.Range(editor.document.positionAt(a), editor.document.positionAt(b))) : []
      editor.setDecorations(types.get(c.id)!, ranges)
    }
  }
  /** the pages routes.js renders as islands (their first line gets the island mark) */
  const islandPages = (): Set<string> => {
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
    const file = folder && join(folder, 'src/routes.js')
    if (!file || !existsSync(file)) return new Set()
    const out = new Set<string>()
    for (const m of readFileSync(file, 'utf8').matchAll(/page\(\s*['"]\.\/([^'"]+)['"]\s*,\s*\{[^}]*mode:\s*['"]island['"]/g)) out.add(join(folder!, 'src', m[1]))
    return out
  }
  let timer: NodeJS.Timeout | undefined
  context.subscriptions.push(
    ...types.values(),
    vscode.window.onDidChangeActiveTextEditor(paint),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document !== vscode.window.activeTextEditor?.document) return
      clearTimeout(timer)
      timer = setTimeout(() => paint(vscode.window.activeTextEditor), 150)
    }),
    vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration('qat.decorations') && paint(vscode.window.activeTextEditor)),
    vscode.languages.onDidChangeDiagnostics((e) => vscode.window.activeTextEditor && e.uris.some((u) => u.toString() === vscode.window.activeTextEditor!.document.uri.toString()) && paint(vscode.window.activeTextEditor)),
  )

  // ---------------------------------------------------------------- CodeLens above a route
  context.subscriptions.push(
    vscode.languages.registerCodeLensProvider({ pattern: '**/src/routes.js' }, {
      provideCodeLenses(document) {
        const folder = vscode.workspace.getWorkspaceFolder(document.uri)?.uri.fsPath
        const reportFile = folder && join(folder, 'dist/report.json')
        const report = reportFile && existsSync(reportFile) ? JSON.parse(readFileSync(reportFile, 'utf8')) : null
        const lenses: vscode.CodeLens[] = []
        const text = document.getText()
        for (const m of text.matchAll(/^\s*'([^']+)':\s*page\(([^\n]*)/gm)) {
          const mode = /mode:\s*'(\w+)'/.exec(m[2])?.[1] ?? 'client'
          const r = report?.routes?.find((x: { path: string }) => x.path === m[1])
          const size = r ? `${(r.gzip / 1000).toFixed(1)} kB` : 'not built'
          const budget = r?.budget ? `budget ${(r.budget / 1000).toFixed(1)} kB${r.over ? ' — over' : ''}` : 'no budget'
          const at = document.positionAt(m.index!)
          lenses.push(new vscode.CodeLens(new vscode.Range(at, at), { title: `${mode} · ${size} · ${budget}`, command: '' }))
        }
        return lenses
      },
    }),
  )

  // ---------------------------------------------------------------- Explain
  context.subscriptions.push(
    vscode.commands.registerCommand('qat.explain', async (file?: string, component?: string) => {
      const target = file ?? vscode.window.activeTextEditor?.document.uri.fsPath
      if (!target || !client) return
      const graph = await client.sendRequest<ComponentGraph[]>('qat/explain', { file: target })
      const panel = vscode.window.createWebviewPanel('qat.explain', `Explain ${component ?? target.replace(/^.*[\\/]/, '')}`, vscode.ViewColumn.Beside, { enableScripts: false, localResourceRoots: [vscode.Uri.file(context.asAbsolutePath('dist/webview'))] })
      const css = (f: string) => panel.webview.asWebviewUri(vscode.Uri.file(context.asAbsolutePath(`dist/webview/${f}`))).toString()
      panel.webview.html = explainPage(graph, { file: target, component, css: ['tokens.css', 'core.css', 'badge.css', 'table.css', 'explain.css'].map(css), cspSource: panel.webview.cspSource, dark: vscode.window.activeColorTheme.kind !== vscode.ColorThemeKind.Light })
    }),
  )

  // ---------------------------------------------------------------- golden states (9c B3)
  context.subscriptions.push(
    vscode.commands.registerCommand('qat.golden', async (snapshot: string) => {
      if (snapshot && existsSync(snapshot)) await vscode.window.showTextDocument(vscode.Uri.file(snapshot))
      else vscode.window.showInformationMessage('No golden snapshots yet: run qatjs test')
    }),
  )

  await client.start()
  paint(vscode.window.activeTextEditor)
}

export function deactivate() {
  return client?.stop()
}
