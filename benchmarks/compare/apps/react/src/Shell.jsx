import { NavLink, Outlet } from 'react-router'
import { useFavs } from './favs.js'

export default function Shell() {
  const count = useFavs((s) => s.ids.length)
  return (
    <>
      <header>
        <NavLink to="/" end>
          Catalog
        </NavLink>
        <NavLink to="/order">Order</NavLink>
        <span className="favs">
          Favorites: <b id="favs">{count}</b>
        </span>
      </header>
      <main>
        <Outlet />
      </main>
    </>
  )
}
