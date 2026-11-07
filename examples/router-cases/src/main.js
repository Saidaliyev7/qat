import { onError, render } from '@qatjs/core'
import routes from './routes.js'

// what the router cannot handle reaches onError (then console.error): the tests read it here
globalThis.__errors = []
onError((e) => globalThis.__errors.push(String(e?.message ?? e)))
render(routes, document.getElementById('app'))
