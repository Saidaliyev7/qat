import { effect, render } from '@qatjs/core'
import { ready } from '@qatjs/core/i18n'
import routes from './routes.js'
import { prefs } from './stores/prefs.js'
import './i18n.js'

// the theme: 'system' leaves it to prefers-color-scheme (site.css), else data-theme on <html>
effect(() => {
  const theme = prefs.theme()
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
  else delete document.documentElement.dataset.theme
})

// (the chrome's first words in before the first render)
await ready
const app = document.getElementById('app')
render(routes, app)
