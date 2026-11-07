import { render } from '@qatjs/core'
import routes from './routes.js'

// (the e2e tests measure from here: the app's first script task)
performance.mark('qat:main')
render(routes, document.getElementById('app'))
