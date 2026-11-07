// The live version transition is on (11b B2): a newer deploy switches into the open page where
// it is safe. The messages are in before the first render.
import '@qat/core/version/live'
import { render } from '@qat/core'
import { ready } from '@qat/core/i18n'
import './app.css'
import routes from './routes.js'
import './session.js'

await ready
render(routes, document.getElementById('app'))
