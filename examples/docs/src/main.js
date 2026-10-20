import { effect, render } from 'qat'
import { takeover } from './boot.js'
import routes from './routes.js'
import { prefs } from './stores/prefs.js'

// the theme: 'system' leaves it to prefers-color-scheme (site.css), else data-theme on <html>
effect(() => {
  const theme = prefs.theme()
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
  else delete document.documentElement.dataset.theme
})

const app = document.getElementById('app')
takeover(app)
render(routes, app)
