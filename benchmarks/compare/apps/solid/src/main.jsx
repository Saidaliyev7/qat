import { lazy } from 'solid-js'
import { render } from 'solid-js/web'
import { A, Route, Router } from '@solidjs/router'
import { favs } from './favs.js'
import Catalog from './pages/Catalog.jsx'
import './app.css'

const Shell = (props) => (
  <>
    <header>
      <A href="/" end>
        Catalog
      </A>
      <A href="/order">Order</A>
      <span class="favs">
        Favorites: <b id="favs">{favs().length}</b>
      </span>
    </header>
    <main>{props.children}</main>
  </>
)

render(
  () => (
    <Router root={Shell}>
      <Route path="/" component={Catalog} />
      <Route path="/item/:id" component={lazy(() => import('./pages/Item.jsx'))} />
      <Route path="/order" component={lazy(() => import('./pages/Order.jsx'))} />
      <Route path="*" component={() => <p id="missing">Not found</p>} />
    </Router>
  ),
  document.getElementById('app'),
)
