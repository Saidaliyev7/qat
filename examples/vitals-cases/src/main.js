import { render } from '@qatjs/core'
import { vitals } from '@qatjs/vitals'
import routes from './routes.js'

vitals({ endpoint: '/vitals', router: routes })
render(routes, document.getElementById('app'))
// (the e2e suite calls it again with other endpoints)
globalThis.__vitals = vitals
