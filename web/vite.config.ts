import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const webRoot = fileURLToPath(new URL('.', import.meta.url))
const tokenFile = fileURLToPath(new URL('../.roughcut-dev-token', import.meta.url))

function devToken(): string {
  try {
    return readFileSync(tokenFile, 'utf8').trim()
  } catch {
    return ''
  }
}

export default defineConfig(() => {
  const token = devToken()
  return {
    root: webRoot,
    plugins: [react()],
    server: {
      host: 'localhost',
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:5178',
          changeOrigin: true,
          headers: token ? { 'x-roughcut-token': token } : {},
        },
      },
    },
    build: { outDir: 'dist', emptyOutDir: true },
  }
})
