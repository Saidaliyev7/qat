import React, { useState } from 'react'
import { BrowserRouter, Routes, Route, NavLink } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ThemeContext } from './theme'
import Checkout from './pages/Checkout'
import Cart from './pages/Cart'

const client = new QueryClient()

export default function App() {
  const [dark, setDark] = useState(false)
  return (
    <QueryClientProvider client={client}>
      <ThemeContext.Provider value={{ primary: dark ? '#7cf' : '#0a7', highlight: dark }}>
        <BrowserRouter>
          <nav>
            <NavLink to="/cart">Cart</NavLink>
            <NavLink to="/checkout">Checkout</NavLink>
            <button onClick={() => setDark((d) => !d)}>{dark ? 'Light' : 'Dark'}</button>
          </nav>
          <Routes>
            <Route path="/cart" element={<Cart />} />
            <Route path="/checkout/:step?" element={<Checkout />} />
          </Routes>
        </BrowserRouter>
      </ThemeContext.Provider>
    </QueryClientProvider>
  )
}
