import { render } from '@qat/core'
import { vitals } from '@qat/vitals'
import routes from './routes.js'

vitals({ endpoint: '/vitals', router: routes })
render(routes, document.getElementById('app'))
// (the e2e suite calls it again with other endpoints)
globalThis.__vitals = vitals
