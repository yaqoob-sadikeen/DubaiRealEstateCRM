// Profile pictures against the real database and private storage: an admin sets
// their own and an agent's picture, the agent sees it and removes it, pictures are
// served only to signed-in staff, old files are deleted and changes are audited.
// Needs fixtures from live-fixtures.cjs (setup).
//   node --env-file=.env.local <this file>
const fs = require('fs')
const path = require('path')
const { BASE, launchBrowser, assertLocalDatabase, connectDb, passTwoStep } = require('./lib.cjs')
assertLocalDatabase()

const DOMAIN = 'svish-test.example.com'
const PASSWORD = 'Test-Passw0rd-' + 'svish'
const STORAGE = path.resolve(process.env.STORAGE_DIR || path.join(process.cwd(), 'storage'))
let passed = 0
let failed = 0
const check = (name, ok, detail = '') => {
  ok ? passed++ : failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : '  -> ' + String(detail).slice(0, 300)}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const stored = (avatarId) => fs.existsSync(path.join(STORAGE, 'avatars', avatarId))

/** A wide PNG drawn in the page. */
const photoFile = async (page) => ({
  name: 'me.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 900
      canvas.height = 600
      const context = canvas.getContext('2d')
      context.fillStyle = '#5a2a82'
      context.fillRect(0, 0, 900, 600)
      return canvas.toDataURL('image/png').split(',')[1]
    }),
    'base64',
  ),
})

;(async () => {
  const db = await connectDb()
  const one = async (sql, args) => (await db.query(sql, args))[0][0]
  const avatarOf = (email) => one('SELECT avatar_id, avatar_type FROM users WHERE email = ?', [email])
  const poll = async (fn, ok, tries = 40) => {
    let value
    for (let i = 0; i < tries; i++) {
      value = await fn()
      if (ok(value)) return value
      await wait(250)
    }
    return value
  }
  const adminEmail = `admin@${DOMAIN}`
  const agentEmail = `agenta1@${DOMAIN}`
  const startedAt = new Date(Date.now() - 1000)

  const browser = await launchBrowser()
  const errors = []
  const signIn = async (who, viewport = { width: 1440, height: 900 }) => {
    const ctx = await browser.newContext({ viewport })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
    await page.locator('input[type=email]').fill(`${who}@${DOMAIN}`)
    await page.locator('.password-wrap input').fill(PASSWORD)
    await page.getByRole('button', { name: /^Sign in/ }).click()
    if (who === 'admin') await passTwoStep(page, `admin@${DOMAIN}`, '.topbar, .m-bottom-nav')
    await page.waitForSelector('.topbar', { timeout: 30000 })
    return { ctx, page }
  }

  // ============================ ADMIN ============================
  const admin = await signIn('admin')
  await admin.page.getByRole('button', { name: 'Account options' }).click()
  await admin.page.getByRole('button', { name: 'Profile picture' }).click()
  const own = admin.page.getByRole('dialog', { name: 'Your profile picture' })
  await own.getByLabel('Choose a profile picture').setInputFiles(await photoFile(admin.page))
  await own.getByRole('button', { name: 'Remove' }).waitFor({ timeout: 15000 })
  const adminRow = await poll(() => avatarOf(adminEmail), (row) => Boolean(row?.avatar_id))
  check('admin: own picture saved', Boolean(adminRow?.avatar_id) && adminRow.avatar_type === 'image/jpeg', JSON.stringify(adminRow))
  check('admin: file is in private storage', stored(adminRow.avatar_id))
  const url = `/api/avatars/${adminRow.avatar_id}`
  const signedIn = await admin.page.request.get(BASE + url)
  const body = await signedIn.body()
  check('picture served to signed-in staff as a JPEG', signedIn.status() === 200 && signedIn.headers()['content-type'] === 'image/jpeg' && body[0] === 0xff && body[1] === 0xd8)
  check('picture is cached privately only', (signedIn.headers()['cache-control'] || '').startsWith('private'))
  const anonymous = await fetch(BASE + url)
  check('picture refused without signing in', anonymous.status === 401, String(anonymous.status))
  const guessed = await admin.page.request.get(`${BASE}/api/avatars/00000000-0000-0000-0000-000000000000`)
  check('unknown picture id: 404', guessed.status() === 404, String(guessed.status()))

  // Replacing deletes the old file.
  await own.getByLabel('Choose a profile picture').setInputFiles(await photoFile(admin.page))
  const replaced = await poll(() => avatarOf(adminEmail), (row) => row?.avatar_id && row.avatar_id !== adminRow.avatar_id)
  check('replace: new picture saved', replaced.avatar_id !== adminRow.avatar_id)
  check('replace: old file deleted', !stored(adminRow.avatar_id) && stored(replaced.avatar_id))
  await own.getByRole('button', { name: 'Close' }).first().click()

  // Admin sets an agent's picture from the Team page.
  await admin.page.locator('.sidebar nav').getByRole('button', { name: 'Team' }).click()
  const card = admin.page.locator('.team-card', { hasText: 'Test agentA1' })
  await card.getByRole('button', { name: /View profile/ }).click()
  const modal = admin.page.locator('.team-profile-modal')
  await modal.getByLabel('Choose a profile picture').setInputFiles(await photoFile(admin.page))
  await modal.getByRole('button', { name: 'Remove' }).waitFor({ timeout: 15000 })
  const agentRow = await poll(() => avatarOf(agentEmail), (row) => Boolean(row?.avatar_id))
  check("admin: sets the agent's picture", Boolean(agentRow?.avatar_id))
  await modal.getByRole('button', { name: 'Close', exact: true }).click()
  check('team card shows it', (await card.locator('.avatar img').count()) === 1)

  // ============================ AGENT ============================
  const agent = await signIn('agenta1')
  const sideImg = agent.page.locator('.sidebar-user .avatar img')
  await sideImg.waitFor({ timeout: 10000 })
  check('agent: sees the picture the admin set', (await sideImg.getAttribute('src')) === `/api/avatars/${agentRow.avatar_id}`)
  check("agent: may open a colleague's picture", (await agent.page.request.get(BASE + `/api/avatars/${replaced.avatar_id}`)).status() === 200)
  await agent.page.getByRole('button', { name: 'Account options' }).click()
  await agent.page.getByRole('button', { name: 'Profile picture' }).click()
  const agentDialog = agent.page.getByRole('dialog', { name: 'Your profile picture' })
  await agentDialog.getByRole('button', { name: 'Remove' }).click()
  await agentDialog.getByRole('button', { name: 'Upload photo' }).waitFor({ timeout: 15000 })
  const cleared = await poll(() => avatarOf(agentEmail), (row) => !row?.avatar_id)
  check('agent: removes their own picture', !cleared.avatar_id && !cleared.avatar_type)
  check('agent: file deleted', !stored(agentRow.avatar_id))
  check('removed picture is no longer served', (await agent.page.request.get(BASE + `/api/avatars/${agentRow.avatar_id}`)).status() === 404)

  // ============================ AUDIT ============================
  const [audits] = await db.query(
    "SELECT actor_name, summary FROM audit_log WHERE action = 'staff.avatar' AND created_at >= ? ORDER BY created_at",
    [startedAt],
  )
  const summaries = audits.map((row) => row.summary)
  check('audit: every change recorded', audits.length >= 4, JSON.stringify(summaries))
  check('audit: says whose picture changed', summaries.some((s) => s === 'Changed Test agentA1’s profile picture') && summaries.includes('Removed their profile picture'), JSON.stringify(summaries))

  // Clean up the admin's picture.
  await admin.page.locator('.sidebar-account-trigger').click()
  await admin.page.getByRole('button', { name: 'Profile picture' }).click()
  await own.getByRole('button', { name: 'Remove' }).click()
  const done = await poll(() => avatarOf(adminEmail), (row) => !row?.avatar_id)
  check('cleanup: admin picture removed', !done.avatar_id && !stored(replaced.avatar_id))

  check('no page errors', errors.length === 0, errors.join(' | '))
  await browser.close()
  await db.end()
  console.log(`\n${passed}/${passed + failed} checks passed`)
  process.exit(failed ? 1 : 0)
})().catch((error) => {
  console.error('CRASH', error)
  process.exit(1)
})
