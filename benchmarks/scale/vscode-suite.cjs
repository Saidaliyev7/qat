// Inside VS Code's extension host: time completions in big.qx (a 2,000-line component).
const { writeFileSync } = require('node:fs')
const vscode = require('vscode')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const label = (i) => (typeof i.label === 'string' ? i.label : i.label.label)

exports.run = async function run() {
  const out = {}
  try {
    const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'big.qx')
    const doc = await vscode.workspace.openTextDocument(uri)
    const editor = await vscode.window.showTextDocument(doc)
    const at = () => doc.positionAt(doc.getText().indexOf('{cou}') + 4)
    // the server is ready when the {cou} error (an unknown name) is reported
    const t0 = Date.now()
    for (let k = 0; k < 300 && !vscode.languages.getDiagnostics(uri).length; k++) await sleep(100)
    out.firstDiagnosticsMs = Date.now() - t0
    const complete = async () => {
      const t = performance.now()
      const r = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', uri, at())
      return [performance.now() - t, r.items.map(label)]
    }
    const [first, items] = await complete()
    out.firstCompletionMs = Math.round(first)
    out.found = ['count0', 'count144', 'total', 'state', 'derived'].filter((n) => items.includes(n))
    // typing: an edit far above, then a completion (the server re-generates the shadow)
    const times = []
    for (let i = 0; i < 20; i++) {
      await editor.edit((e) => e.insert(new vscode.Position(1, 0), `  // edit ${i}\n`))
      await sleep(50)
      times.push((await complete())[0])
    }
    times.sort((a, b) => a - b)
    out.afterEditMs = { min: Math.round(times[0]), median: Math.round(times[10]), p95: Math.round(times[18]), max: Math.round(times[19]) }
  } catch (e) {
    out.error = String(e && e.stack ? e.stack : e)
  }
  writeFileSync(process.env.QAT_E2E_OUT, JSON.stringify(out, null, 2))
}
