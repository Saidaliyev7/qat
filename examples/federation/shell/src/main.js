// (each remote's newer deploy switched into the open page alone, 12 A2: e2e/live.spec.js)
import '@qatjs/federate/live'
import { render } from '@qatjs/core'
import routes from './routes.js'

render(routes, document.getElementById('app'))
