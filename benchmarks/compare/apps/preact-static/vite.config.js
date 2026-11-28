import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'

// (the catalog and the order form are rendered at build; an item's page in the browser)
export default defineConfig({ plugins: [preact({ prerender: { enabled: true, renderTarget: '#app', additionalPrerenderRoutes: ['/order'] } })] })
