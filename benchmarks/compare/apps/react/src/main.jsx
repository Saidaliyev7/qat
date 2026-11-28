import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createBrowserRouter, RouterProvider } from 'react-router'
import Shell from './Shell.jsx'
import Catalog from './pages/Catalog.jsx'
import Missing from './pages/Missing.jsx'
import './app.css'

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })
const router = createBrowserRouter([
  {
    path: '/',
    Component: Shell,
    children: [
      { index: true, Component: Catalog },
      { path: 'item/:id', lazy: () => import('./pages/Item.jsx') },
      { path: 'order', lazy: () => import('./pages/Order.jsx') },
      { path: '*', Component: Missing },
    ],
  },
])

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
