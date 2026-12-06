import { config } from 'dotenv'
import { defineConfig } from 'drizzle-kit'
import { mysqlConnectionConfig } from './src/db/connection'

// Same settings file the app uses in development.
config({ path: '.env.local', quiet: true })

export default defineConfig({
  dialect: 'mysql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  casing: 'snake_case',
  dbCredentials: mysqlConnectionConfig(),
  strict: true,
  verbose: true,
})
