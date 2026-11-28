import { LocationProvider, Route, Router, hydrate, lazy, prerender as ssr, useLocation } from 'preact-iso'
import { cache } from './load.js'
import { favs, restore } from './favs.js'
import Catalog from './pages/Catalog.jsx'
import './app.css'

const Item = lazy(() => import('./pages/Item.jsx'))
const Order = lazy(() => import('./pages/Order.jsx'))
const Missing = () => <p id="missing">Not found</p>

function Header() {
  const { path } = useLocation()
  return (
    <header>
      <a href="/" aria-current={path === '/' ? 'page' : undefined}>
        Catalog
      </a>
      <a href="/order" aria-current={path === '/order' ? 'page' : undefined}>
        Order
      </a>
      <span class="favs">
        Favorites: <b id="favs">{favs.value.length}</b>
      </span>
    </header>
  )
}

const App = () => (
  <LocationProvider>
    <Header />
    <main>
      <Router>
        <Route path="/" component={Catalog} />
        <Route path="/item/:id" component={Item} />
        <Route path="/order" component={Order} />
        <Route default component={Missing} />
      </Router>
    </main>
  </LocationProvider>
)

if (typeof document !== 'undefined') {
  hydrate(<App />, document.getElementById('app'))
  restore()
}

/** the page at build: its markup, and the data it was made from for the browser to start with */
export async function prerender() {
  // (Vite's loader of a lazy route's files reads `window` where there is none)
  globalThis.window ??= {}
  const { html } = await ssr(<App />)
  return { html, links: new Set(['/order']), data: Object.fromEntries(cache) }
}
