import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// /api is the task's API (started separately: see README.md)
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': process.env.API_URL ?? 'http://localhost:4900' } },
})
