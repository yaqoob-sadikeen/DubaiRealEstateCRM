// Turns off an admin's two-step sign-in, for someone who lost their phone and
// their recovery codes. They set it up again (new QR code) at their next sign-in.
// Run it only after checking who is asking, e.g. in person.
//
//   npm run mfa:reset -- admin@example.com

import { randomUUID } from 'node:crypto'
import mysql from 'mysql2/promise'

const email = process.argv[2]?.trim().toLowerCase()
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Usage: npm run mfa:reset -- admin@example.com')
  process.exit(1)
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set in .env.local')
  process.exit(1)
}
// Same TLS rules as src/db/connection.ts.
const url = new URL(process.env.DATABASE_URL)
const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname)
const ssl = process.env.DATABASE_SSL === 'false' ? undefined : local ? { rejectUnauthorized: false } : { rejectUnauthorized: true }
const connection = await mysql.createConnection({ uri: process.env.DATABASE_URL, ssl, timezone: 'Z' })
// created_at defaults must be UTC whatever time zone the server runs in.
await connection.query("SET time_zone = '+00:00'")
try {
  const [[user]] = await connection.query('SELECT id, name FROM users WHERE email = ? LIMIT 1', [email])
  if (!user) {
    console.error(`No staff account with the email ${email}.`)
    process.exitCode = 1
  } else {
    await connection.query(
      'UPDATE users SET mfa_secret = NULL, mfa_enabled_at = NULL, mfa_recovery_codes = NULL, mfa_last_step = NULL WHERE id = ?',
      [user.id],
    )
    await connection.query(
      "INSERT INTO audit_log (id, actor_name, action, entity_type, entity_id, summary) VALUES (?, 'Server operator', 'auth.mfa_reset', 'user', ?, ?)",
      [randomUUID(), user.id, `Two-step sign-in reset for ${user.name} from the server`],
    )
    console.log(`Two-step sign-in reset for ${user.name}. They will set it up again at their next sign-in.`)
  }
} finally {
  await connection.end()
}
