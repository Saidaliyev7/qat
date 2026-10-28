import { render } from 'qat'
import { ready } from 'qat/i18n'
import routes from './routes.js'

// (the first messages in before the first render: in qat dev the catalog, in a build the chunks')
await ready
render(routes, document.getElementById('app'))
