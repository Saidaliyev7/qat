import { render } from 'preact'
import { LocationProvider, Route, Router, lazy, useLocation } from 'preact-iso'
import { favs } from './favs.js'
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

render(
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
  </LocationProvider>,
  document.getElementById('app'),
)
