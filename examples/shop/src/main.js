import { render } from 'qat'
import { ready } from 'qat/i18n'
import routes from './routes.js'
// (the contract's client served in memory: src/backend.js)
import './backend.js'

// (the first messages in before the first render: in qat dev the catalog, in a build the chunks')
await ready
render(routes, document.getElementById('app'))

// (dev only: a report() download button; a build has no trace of it, docs/debug.md)
if (import.meta.env.DEV) import('./dev/report-button.js').then((m) => m.mountReportButton())
