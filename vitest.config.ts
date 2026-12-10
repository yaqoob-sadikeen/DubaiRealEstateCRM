import path from 'path'
import { fileURLToPath } from 'url'
import { config } from 'dotenv'
import { defineConfig } from 'vitest/config'

// Read TEST_DATABASE_URL (and friends) from .env.local when present; CI sets them directly.
config({ path: '.env.local', quiet: true })

const dirname = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(dirname, 'src'),
      // `server-only` throws outside Next's server bundle; tests run on the server anyway.
      'server-only': path.resolve(dirname, 'tests/stubs/server-only.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    // Integration tests share one test database, so files run one at a time.
    fileParallelism: false,
    testTimeout: 20_000,
  },
})
