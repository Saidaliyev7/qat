import { render } from '@qat/core'
import { ready } from '@qat/core/i18n'
import routes from './routes.js'

// (the first messages in before the first render: in qat dev the catalog, in a build the chunks')
await ready
render(routes, document.getElementById('app'))
