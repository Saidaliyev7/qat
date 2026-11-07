import { render } from '@qatjs/core'
import { ready } from '@qatjs/core/i18n'
import routes from './routes.js'

// (the first messages in before the first render: in qatjs dev the catalog, in a build the chunks')
await ready
render(routes, document.getElementById('app'))
