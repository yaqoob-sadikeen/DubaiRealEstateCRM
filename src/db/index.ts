import 'server-only'

import { drizzle } from 'drizzle-orm/mysql2'
import mysql from 'mysql2/promise'
import { mysqlConnectionConfig } from './connection'
import * as schema from './schema'

// Reuse one connection pool across hot reloads in development.
const globalForDb = globalThis as unknown as { svishPool?: mysql.Pool }

function createPool() {
  const created = mysql.createPool({
    ...mysqlConnectionConfig(),
    connectionLimit: 10,
    // Store and read DATETIME values as UTC.
    timezone: 'Z',
  })
  // The database's own defaults (CURRENT_TIMESTAMP for created_at / updated_at)
  // must be UTC too, whatever time zone the MySQL server runs in.
  created.pool.on('connection', (connection) => {
    connection.query("SET time_zone = '+00:00'")
  })
  return created
}

const pool = globalForDb.svishPool ?? createPool()
if (process.env.NODE_ENV !== 'production') globalForDb.svishPool = pool

export const db = drizzle(pool, { schema, mode: 'default', casing: 'snake_case' })
export { schema }
