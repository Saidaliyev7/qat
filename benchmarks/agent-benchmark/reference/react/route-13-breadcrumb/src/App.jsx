import { Link, Outlet, Route, Routes, useParams } from 'react-router-dom'

const shop = {
  tools: { name: 'Tools', items: { hammer: 'Hammer', saw: 'Saw' } },
  books: { name: 'Books', items: { dune: 'Dune' } },
}

function Breadcrumb() {
  const { cat, item } = useParams()
  const trail = [{ name: 'Shop', to: '/shop' }]
  if (shop[cat]) trail.push({ name: shop[cat].name, to: `/shop/${cat}` })
  if (shop[cat]?.items[item]) trail.push({ name: shop[cat].items[item], to: `/shop/${cat}/${item}` })
  return (
    <nav aria-label="Breadcrumb" data-testid="breadcrumb">
      <ol>
        {trail.map((c, i) =>
          i < trail.length - 1 ? (
            <li key={c.to}><Link to={c.to}>{c.name}</Link></li>
          ) : (
            <li key={c.to} aria-current="page">{c.name}</li>
          ),
        )}
      </ol>
    </nav>
  )
}

function Layout() {
  return (
    <>
      <Breadcrumb />
      <main>
        <Outlet />
      </main>
    </>
  )
}

function Shop() {
  return (
    <>
      <h1>Shop</h1>
      <ul>
        {Object.entries(shop).map(([slug, c]) => (
          <li key={slug}><Link data-testid={`cat-${slug}`} to={`/shop/${slug}`}>{c.name}</Link></li>
        ))}
      </ul>
    </>
  )
}

function Category() {
  const { cat } = useParams()
  const c = shop[cat]
  if (!c) return <h1>No such category</h1>
  return (
    <>
      <h1>{c.name}</h1>
      <ul>
        {Object.entries(c.items).map(([slug, name]) => (
          <li key={slug}><Link data-testid={`item-${slug}`} to={`/shop/${cat}/${slug}`}>{name}</Link></li>
        ))}
      </ul>
    </>
  )
}

function Item() {
  const { cat, item } = useParams()
  return <h1>{shop[cat]?.items[item] ?? 'No such item'}</h1>
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Link data-testid="to-shop" to="/shop">Shop</Link>} />
      <Route path="/shop" element={<Layout />}>
        <Route index element={<Shop />} />
        <Route path=":cat" element={<Category />} />
        <Route path=":cat/:item" element={<Item />} />
      </Route>
    </Routes>
  )
}
