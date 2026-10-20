import { useState } from 'react'
import { Link, Outlet, Route, Routes } from 'react-router-dom'

function Settings() {
  const [count, setCount] = useState(0)
  return (
    <div className="settings">
      <aside>
        <nav>
          <Link data-testid="nav-profile" to="/settings/profile">Profile</Link>
          <Link data-testid="nav-account" to="/settings/account">Account</Link>
        </nav>
        <p>
          Clicks: <span data-testid="sidebar-count">{count}</span>{' '}
          <button data-testid="sidebar-inc" onClick={() => setCount((c) => c + 1)}>+1</button>
        </p>
      </aside>
      <section>
        <Outlet />
      </section>
    </div>
  )
}

function Page({ title }) {
  const [count, setCount] = useState(0)
  return (
    <>
      <h1>{title}</h1>
      <p>
        On this page: <span data-testid="page-count">{count}</span>{' '}
        <button data-testid="page-inc" onClick={() => setCount((c) => c + 1)}>+1</button>
      </p>
    </>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Link data-testid="to-settings" to="/settings/profile">Settings</Link>} />
      <Route path="/settings" element={<Settings />}>
        <Route path="profile" element={<Page key="profile" title="Profile" />} />
        <Route path="account" element={<Page key="account" title="Account" />} />
      </Route>
    </Routes>
  )
}
