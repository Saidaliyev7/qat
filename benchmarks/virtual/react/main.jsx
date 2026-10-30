import { createRoot, hydrateRoot } from 'react-dom/client'
import App from './app.jsx'

const el = document.getElementById('app')
el.firstElementChild ? hydrateRoot(el, <App />) : createRoot(el).render(<App />)
