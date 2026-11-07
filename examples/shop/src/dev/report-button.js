// Dev only (main.js loads it under `import.meta.env.DEV`, so `qatjs compress` drops it, file and
// all): a "Download report()" button at the foot of the page. It calls @qatjs/devtools' report() —
// the state now, the last errors, the action log as a replayable sequence, redaction applied —
// and offers the JSON as a download, ready for `qatjs replay` or `qatjs repro` (docs/debug.md).
export function mountReportButton() {
  const bar = document.createElement('footer')
  bar.className = 'dev-report'
  bar.dataset.dev = 'report'
  Object.assign(bar.style, { margin: '2rem auto 1rem', maxWidth: '48rem', padding: '0 1rem', font: '13px system-ui, sans-serif' })
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = 'Download report()'
  button.title = 'Dev only: the state, the errors and the action log as JSON (qatjs replay / qatjs repro)'
  Object.assign(button.style, { font: 'inherit', padding: '0.35em 0.8em', border: '1px solid #4a5568', borderRadius: '4px', background: '#fff', color: '#1a202c', cursor: 'pointer' })
  button.addEventListener('click', async () => {
    const { report } = await import('@qatjs/devtools')
    const json = JSON.stringify(report(), null, 2) + '\n'
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
    a.download = `qat-report-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  })
  bar.append(button)
  document.body.append(bar)
}
