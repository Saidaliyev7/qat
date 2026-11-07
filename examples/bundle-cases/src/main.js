import { render } from '@qat/core'
import { ready } from './i18n.js'
import routes from './routes.js'

await ready
render(routes, document.getElementById('app'))
