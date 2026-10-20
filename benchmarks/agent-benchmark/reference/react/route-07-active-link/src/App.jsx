import { Link, NavLink, Outlet, Route, Routes, useParams } from 'react-router-dom'

function Shell() {
  return (
    <>
      <nav>
        <NavLink data-testid="nav-home" to="/" end>Home</NavLink>{' '}
        <NavLink data-testid="nav-about" to="/about">About</NavLink>{' '}
        <NavLink data-testid="nav-team" to="/team">Team</NavLink>
      </nav>
      <main>
        <Outlet />
      </main>
    </>
  )
}

function Member() {
  const { name } = useParams()
  return <h1>{name}</h1>
}

export default function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route path="/" element={<h1>Home</h1>} />
        <Route path="/about" element={<h1>About</h1>} />
        <Route
          path="/team"
          element={
            <>
              <h1>Team</h1>
              <Link data-testid="member-ada" to="/team/ada">Ada</Link>
            </>
          }
        />
        <Route path="/team/:name" element={<Member />} />
      </Route>
    </Routes>
  )
}
