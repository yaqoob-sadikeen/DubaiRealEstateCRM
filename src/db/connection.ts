import { readFileSync } from 'fs'

// Turns DATABASE_URL into MySQL connection settings. Shared by the app
// (src/db/index.ts) and the migration tool (drizzle.config.ts).
//
// Connections always use TLS: MySQL 8 needs it to log in safely.
// - On this computer (localhost) the server's self-signed certificate is
//   accepted; the traffic never leaves the machine.
// - Anywhere else the certificate is verified. If your host gives you a CA
//   certificate file, point DATABASE_SSL_CA at it.
// - DATABASE_SSL=false turns TLS off (only for servers that don't support it).

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

export function mysqlConnectionConfig(url = process.env.DATABASE_URL) {
  if (!url) {
    throw new Error('DATABASE_URL is not set. Add it to .env.local (see .env.example).')
  }
  const parsed = new URL(url)
  const local = LOCAL_HOSTS.has(parsed.hostname)
  const caPath = process.env.DATABASE_SSL_CA
  const ssl =
    process.env.DATABASE_SSL === 'false'
      ? undefined
      : local
        ? { rejectUnauthorized: false }
        : { rejectUnauthorized: true, ...(caPath ? { ca: readFileSync(caPath, 'utf8') } : {}) }

  return {
    host: parsed.hostname.replace(/^\[|\]$/g, ''),
    port: Number(parsed.port || 3306),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: decodeURIComponent(parsed.pathname.slice(1)),
    ssl,
  }
}
