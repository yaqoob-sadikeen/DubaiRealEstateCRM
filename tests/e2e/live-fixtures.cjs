// Test fixtures for the MySQL backend: `setup` or `teardown`.
// Run from the project folder with: node --env-file=.env.local <this file> setup
const { BASE, OUTPUT_DIR, launchBrowser, assertLocalDatabase, connectDb, sealMfaSecret, TEST_MFA_SECRET, TEST_RECOVERY_CODE, recoveryHash } = require('./lib.cjs')
assertLocalDatabase()
const fs = require('fs')
const path = require('path')
const { randomUUID } = require('crypto')
const { cert, initializeApp } = require('firebase-admin/app')
const { getAuth } = require('firebase-admin/auth')

const PASSWORD = 'Test-Passw0rd-' + 'svish'
const DOMAIN = 'svish-test.example.com'
const people = {
  admin: { role: 'admin', team: 'A' },
  managerA: { role: 'manager', team: 'A' },
  agentA1: { role: 'agent', team: 'A' },
  agentA2: { role: 'agent', team: 'A' },
  managerB: { role: 'manager', team: 'B' },
  agentB: { role: 'agent', team: 'B' },
  inactive: { role: 'agent', team: 'A', active: false },
}
const emailOf = (key) => `${key.toLowerCase()}@${DOMAIN}`
const firebaseOnly = { pending: true, unverified: false } // Firebase accounts not in MySQL

const auth = getAuth(
  initializeApp({
    credential: cert({
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    }),
  }),
)

async function connect() {
  const url = new URL(process.env.DATABASE_URL)
  return connectDb()
}

async function teardown() {
  const db = await connect()
  const [teams] = await db.query("SELECT id FROM teams WHERE name LIKE 'Test Team %'")
  const teamIds = teams.map((t) => t.id)
  const [users] = await db.query('SELECT id FROM users WHERE email LIKE ?', [`%@${DOMAIN}`])
  const userIds = users.map((u) => u.id)
  if (teamIds.length) {
    // Deals first (they reference leads); their payments and KYC records go with them.
    await db.query('DELETE FROM kyc_records WHERE lead_id IN (SELECT id FROM leads WHERE team_id IN (?))', [teamIds])
    for (const table of ['commission_payouts', 'deals', 'viewings', 'integration_keys', 'crm_tasks', 'activities', 'protected_documents', 'booking_payments']) {
      await db.query(`DELETE FROM ${table} WHERE team_id IN (?)`, [teamIds])
    }
    await db.query('DELETE FROM leads WHERE team_id IN (?)', [teamIds])
  }
  if (userIds.length) {
    await db.query('DELETE FROM portal_feeds WHERE created_by_id IN (?)', [userIds])
    await db.query('DELETE FROM crm_tasks WHERE assignee_id IN (?)', [userIds])
    await db.query('DELETE FROM users WHERE id IN (?)', [userIds])
  }
  // Test property photos: remove the files, then the rows go with their property.
  const [photoRows] = await db.query(
    "SELECT pp.storage_key FROM property_photos pp JOIN properties p ON p.id = pp.property_id WHERE p.title LIKE 'E2E Property %'",
  )
  const storageRoot = path.resolve(process.env.STORAGE_DIR || path.join(process.cwd(), 'storage'))
  for (const { storage_key } of photoRows) fs.rmSync(path.join(storageRoot, storage_key), { force: true })
  await db.query("DELETE FROM properties WHERE title LIKE 'E2E Property %'")
  if (teamIds.length) await db.query('DELETE FROM teams WHERE id IN (?)', [teamIds])
  await db.end()
  const list = await auth.listUsers(1000)
  const testUids = list.users.filter((u) => u.email?.endsWith('@' + DOMAIN)).map((u) => u.uid)
  if (testUids.length) await auth.deleteUsers(testUids)
  console.log(`teardown: removed ${userIds.length} staff rows, ${teamIds.length} teams, ${testUids.length} Firebase users`)
}

async function setup() {
  await teardown()
  const db = await connect()
  const team = { A: randomUUID(), B: randomUUID() }
  await db.query('INSERT INTO teams (id, name) VALUES (?, ?), (?, ?)', [team.A, 'Test Team A', team.B, 'Test Team B'])
  const ids = {}
  for (const [key, p] of Object.entries(people)) {
    ids[key] = randomUUID()
    await db.query(
      'INSERT INTO users (id, email, name, role, team_id, active, languages) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [ids[key], emailOf(key), `Test ${key}`, p.role, team[p.team], p.active !== false, '["English"]'],
    )
  }
  // The test admin has two-step sign-in on, with a known key and recovery code (lib.cjs).
  await db.query('UPDATE users SET mfa_secret = ?, mfa_enabled_at = ?, mfa_recovery_codes = ? WHERE id = ?', [
    sealMfaSecret(TEST_MFA_SECRET),
    new Date(),
    JSON.stringify([recoveryHash(TEST_RECOVERY_CODE)]),
    ids.admin,
  ])
  const lead = async (name, teamKey, agentKey) => {
    const id = randomUUID()
    await db.query(
      "INSERT INTO leads (id, name, phone, source, stage, currency, team_id, assigned_agent_id) VALUES (?, ?, '+971 500000000', 'Bayut', 'new', 'AED', ?, ?)",
      [id, name, team[teamKey], agentKey ? ids[agentKey] : null],
    )
    return id
  }
  const leads = {
    L1: await lead('Test Lead A1', 'A', 'agentA1'),
    L2: await lead('Test Lead A2', 'A', 'agentA2'),
    L3: await lead('Test Lead A-manager', 'A', 'managerA'),
    L4: await lead('Test Lead B', 'B', 'agentB'),
  }
  const task = (title, teamKey, assignee, leadId) =>
    db.query(
      "INSERT INTO crm_tasks (id, title, lead_id, assignee_id, team_id, due_at, status) VALUES (?, ?, ?, ?, ?, NOW(3) + INTERVAL 1 DAY, 'open')",
      [randomUUID(), title, leadId, ids[assignee], team[teamKey]],
    )
  // Same duplicate key the app stores (see drizzle/0004).
  await db.query("UPDATE leads SET phone_key = IF(CHAR_LENGTH(REGEXP_REPLACE(phone, '[^0-9]', '')) >= 5, RIGHT(REGEXP_REPLACE(phone, '[^0-9]', ''), 9), NULL) WHERE team_id IN (?)", [[team.A, team.B]])
  await task('Test Task A1', 'A', 'agentA1', leads.L1)
  await task('Test Task A2', 'A', 'agentA2', leads.L2)
  await task('Test Task B', 'B', 'agentB', leads.L4)
  // Agent A1 has a task on a lead they can't see: its name must not leak.
  await task('Test Task A1 on A2 lead', 'A', 'agentA1', leads.L2)
  await db.end()

  for (const key of Object.keys(people)) {
    await auth.createUser({ email: emailOf(key), password: PASSWORD, emailVerified: true })
  }
  await auth.createUser({ email: emailOf('pending'), password: PASSWORD, emailVerified: true, displayName: 'Test Pending' })
  await auth.createUser({ email: emailOf('unverified'), password: PASSWORD, emailVerified: false })
  console.log('setup: done')
}

const command = process.argv[2]
;(command === 'setup' ? setup() : teardown())
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
