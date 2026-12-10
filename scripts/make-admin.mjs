// Makes someone an active administrator. Use it once to create the first admin;
// after that, admins manage everyone else from the Team page.
//
//   npm run db:make-admin -- you@example.com "Your Name" "Head Office"
//
// The email must match the one they sign in with (Google or email/password).
// The team is created if it doesn't exist; it defaults to "Head Office".

import { randomUUID } from 'node:crypto'
import mysql from 'mysql2/promise'

const [emailArg, nameArg, teamArg] = process.argv.slice(2)
const email = emailArg?.trim().toLowerCase()
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Usage: npm run db:make-admin -- you@example.com "Your Name" ["Team name"]')
  process.exit(1)
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set in .env.local')
  process.exit(1)
}

const teamName = (teamArg || 'Head Office').trim().slice(0, 120)
// Same TLS rules as src/db/connection.ts.
const url = new URL(process.env.DATABASE_URL)
const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname)
const ssl =
  process.env.DATABASE_SSL === 'false'
    ? undefined
    : local
      ? { rejectUnauthorized: false }
      : { rejectUnauthorized: true }
const connection = await mysql.createConnection({ uri: process.env.DATABASE_URL, ssl, timezone: 'Z' })
// created_at defaults must be UTC whatever time zone the server runs in.
await connection.query("SET time_zone = '+00:00'")
try {
  await connection.beginTransaction()

  let [[team]] = await connection.query('SELECT id FROM teams WHERE name = ? LIMIT 1', [teamName])
  if (!team) {
    team = { id: randomUUID() }
    await connection.query('INSERT INTO teams (id, name) VALUES (?, ?)', [team.id, teamName])
    console.log(`Created team "${teamName}".`)
  }

  const [[existing]] = await connection.query('SELECT id, name FROM users WHERE email = ? LIMIT 1', [email])
  if (existing) {
    await connection.query(
      "UPDATE users SET role = 'admin', active = TRUE, team_id = COALESCE(team_id, ?) WHERE id = ?",
      [team.id, existing.id],
    )
    console.log(`${existing.name} <${email}> is now an active administrator.`)
  } else {
    const name = (nameArg || email.split('@')[0]).trim().slice(0, 120)
    await connection.query(
      "INSERT INTO users (id, email, name, role, team_id, active, languages) VALUES (?, ?, ?, 'admin', ?, TRUE, ?)",
      [randomUUID(), email, name, team.id, JSON.stringify(['English'])],
    )
    console.log(`Added ${name} <${email}> as an active administrator.`)
  }

  await connection.commit()
  console.log('They can now sign in at http://localhost:3000 with Google or email/password.')
} catch (error) {
  await connection.rollback()
  console.error('Failed:', error.message)
  process.exitCode = 1
} finally {
  await connection.end()
}
