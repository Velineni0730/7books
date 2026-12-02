import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Local development:  leave VITE_API_URL empty in .env.local — the dev server proxies /api and
// /uploads to the backend below, so the browser only ever talks to http://localhost:5173.
// Change the target with DEV_API_TARGET (e.g. when the backend runs on another port).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = env.DEV_API_TARGET || 'http://localhost:5001'
  return {
    plugins: [react(), tailwindcss()],
    server: {
      proxy: {
        '/api': { target, changeOrigin: true },
        '/uploads': { target, changeOrigin: true },
      },
    },
  }
})
