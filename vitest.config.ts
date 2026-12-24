import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@pincer/shared': fileURLToPath(new URL('./shared/src/index.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 60_000,
    include: ['shared/test/**/*.test.ts', 'server/test/**/*.test.ts', 'web/test/**/*.test.ts', 'desktop/test/**/*.test.ts'],
  },
})
