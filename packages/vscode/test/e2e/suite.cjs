// Runs inside VS Code's extension host (--extensionTestsPath): drives the real editor features on a
// .qx workspace and writes what they returned to $QAT_E2E_OUT.
const { writeFileSync } = require('node:fs')
const vscode = require('vscode')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const label = (i) => (typeof i.label === 'string' ? i.label : i.label.label)
const where = (l) => {
  const uri = l.targetUri ?? l.uri
  const range = l.targetSelectionRange ?? l.targetRange ?? l.range
  return `${uri.path.split('/').pop()}:${range.start.line + 1}`
}

exports.run = async function run() {
  const out = {}
  try {
    const root = vscode.workspace.workspaceFolders[0].uri
    const app = vscode.Uri.joinPath(root, 'app.qx')
    const doc = await vscode.workspace.openTextDocument(app)
    await vscode.window.showTextDocument(doc)
    const pos = (needle, offset = 0) => doc.positionAt(doc.getText().indexOf(needle) + offset)
    out.languageId = doc.languageId

    let ds = []
    for (let k = 0; k < 150 && ds.length < 3; k++) {
      await sleep(200)
      ds = vscode.languages.getDiagnostics(app)
    }
    out.diagnostics = ds.map((d) => `${d.range.start.line + 1}:${d.range.start.character + 1} ${typeof d.code === 'object' ? d.code.value : d.code} ${d.source}`)

    const completion = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', app, pos('{cou}', 4))
    out.completion = completion.items.map(label).filter((l) => ['count', 'derived', 'state', 'Card'].includes(l)).sort()
    // (D345: none of the names the shadow TSX uses; and Qat's own syntax where it stands — the events after `on:`)
    out.completionInternals = completion.items.map(label).filter((l) => /^__qx_|^_qstat$/.test(l))
    const events = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', app, pos('on:click', 3))
    out.completionEvents = events.items.map(label).filter((l) => ['click', 'outside', 'swipe:left', 'AbortController'].includes(l)).sort()

    const toCard = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', app, pos('<Card', 2))
    out.definitionComponent = toCard.map(where)
    const toState = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', app, pos('count++', 1))
    out.definitionState = toState.map(where)

    const hover = await vscode.commands.executeCommand('vscode.executeHoverProvider', app, pos('count++', 1))
    out.hover = hover.flatMap((h) => h.contents.map((c) => (typeof c === 'string' ? c : c.value))).join('\n').match(/let count: \w+/)?.[0]

    const fixes = await vscode.commands.executeCommand('vscode.executeCodeActionProvider', app, ds.find((d) => d.code === 'QX-REACT-ATTR')?.range ?? new vscode.Range(0, 0, 0, 0))
    out.codeActions = fixes.map((a) => a.title)

    // .tsx → .qx through VS Code's own TypeScript and @qatjs/typescript-plugin
    const main = vscode.Uri.joinPath(root, 'main.tsx')
    const mdoc = await vscode.workspace.openTextDocument(main)
    await vscode.window.showTextDocument(mdoc)
    let fromTs = []
    for (let k = 0; k < 150 && !fromTs.some((l) => where(l).startsWith('card.qx')); k++) {
      await sleep(200)
      fromTs = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', main, mdoc.positionAt(mdoc.getText().indexOf('<Card') + 2))
    }
    out.definitionFromTsx = fromTs.map(where)
    let tsDs = []
    for (let k = 0; k < 50 && !tsDs.length; k++) {
      await sleep(200)
      tsDs = vscode.languages.getDiagnostics(main)
    }
    out.tsxDiagnostics = tsDs.map((d) => `${d.range.start.line + 1}:${d.range.start.character + 1} ${typeof d.code === 'object' ? d.code.value : d.code}`)

    // the grammar: scopes VS Code assigns to Qat's syntax
    const g = vscode.Uri.joinPath(root, 'grammar.qx')
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(g))
    const tokens = await vscode.commands.executeCommand('_workbench.captureSyntaxTokens', g)
    const scopeOf = (text, nth = 0) => tokens.filter((t) => t.c.trim() === text)[nth]?.t ?? null
    out.grammar = {
      macro: scopeOf('state'),
      derived: scopeOf('derived'),
      blockIf: scopeOf('if'),
      blockClose: scopeOf('/'),
      blockFor: scopeOf('for'),
      onNamespace: scopeOf('on'),
      onEvent: scopeOf('click'),
      modifier: scopeOf('prevent'),
      bindNamespace: scopeOf('bind'),
      classNamespace: scopeOf('class'),
      cssProperty: scopeOf('color'),
    }

    // styles (additions §5.1): class and token completion, hover with the rules
    const st = vscode.Uri.joinPath(root, 'styled.qx')
    const sdoc = await vscode.workspace.openTextDocument(st)
    await vscode.window.showTextDocument(sdoc)
    const spos = (needle, offset) => sdoc.positionAt(sdoc.getText().indexOf(needle) + offset)
    let classItems = []
    for (let k = 0; k < 50 && !classItems.includes('btn-primary'); k++) {
      await sleep(200)
      classItems = (await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', st, spos('btn ', 4))).items.map(label)
    }
    out.classCompletion = classItems.filter((l) => ['btn', 'btn-primary', 'note'].includes(l)).sort()
    out.tokenCompletion = (await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', st, spos('var(--b', 7))).items.map(label).filter((l) => l.startsWith('--'))
    const shover = await vscode.commands.executeCommand('vscode.executeHoverProvider', st, spos('btn ', 1))
    out.classHover = shover.flatMap((h) => h.contents.map((c) => (typeof c === 'string' ? c : c.value))).join('\n').includes('.btn { padding: 4px; }')
  } catch (e) {
    out.error = String(e && e.stack)
  }
  writeFileSync(process.env.QAT_E2E_OUT, JSON.stringify(out, null, 2))
}
