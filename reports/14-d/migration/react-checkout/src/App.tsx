import { provide, state } from 'qat'
import { ThemeContext } from "./theme.js"

// TODO:qat NavLink: an <a href> now; for the active class use the router’s route signal (class:active={…}) (original: <NavLink to="/cart">)
// TODO:qat NavLink: an <a href> now; for the active class use the router’s route signal (class:active={…}) (original: <NavLink to="/checkout">)

export default function App() {
  const dark = state(false)
  provide(ThemeContext, { get primary() { return dark() ? '#7cf' : '#0a7' }, get highlight() { return dark() } })
  return (
    [
<nav>
            <a href="/cart">Cart</a>
            <a href="/checkout">Checkout</a>
            <button onClick={() => dark.set((d) => !d)}>{dark() ? 'Light' : 'Dark'}</button>
          </nav>,
<qat-outlet />,
]
  )
}
