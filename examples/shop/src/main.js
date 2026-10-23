import { render } from 'qat'
import routes from './routes.js'
// (the contract's client served in memory: src/backend.js)
import './backend.js'

render(routes, document.getElementById('app'))

// (dev only: a report() download button; a build has no trace of it, docs/debug.md)
if (import.meta.env.DEV) import('./dev/report-button.js').then((m) => m.mountReportButton())
