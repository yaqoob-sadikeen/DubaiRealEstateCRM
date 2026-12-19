// Signed-in devices (signing out one device, all other devices, and the admin's
// "Sign out everywhere"), email from a lead (opening the email app, logged on
// the timeline) and the accountant's export, against MySQL and Firebase. Needs
// fixtures (live-fixtures.cjs setup).
//   node --env-file=.env.local <this file>
const fs = require('fs')
const { randomUUID } = require('node:crypto')
const { BASE, OUTPUT_DIR, launchBrowser, assertLocalDatabase, connectDb, passTwoStep } = require('./lib.cjs')
assertLocalDatabase()

const DOMAIN = 'svish-test.example.com'
const PASSWORD = 'Test-Passw0rd-' + 'svish'
const API_KEY = process.env.NEXT_PUBLIC_FIREBASE_API_KEY
let passed = 0
let failed = 0
const check = (name, ok, detail = '') => {
  ok ? passed++ : failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : '  -> ' + String(detail).slice(0, 400)}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/** Signs in through Firebase and the app's session route; returns the session cookie. */
async function apiSession(key) {
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `${key}@${DOMAIN}`, password: PASSWORD, returnSecureToken: true }),
  })
  const { idToken } = await res.json()
  const session = await fetch(`${BASE}/api/app-auth/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1' },
    body: JSON.stringify({ idToken }),
  })
  return (session.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('fb-session=') && c.length > 12) ?? ''
}
/** Whether this cookie still opens the CRM (not the sign-in screen). */
const works = async (cookie) => {
  const html = await fetch(BASE, { headers: { cookie } }).then((r) => r.text())
  return html.includes('Test Lead') && !html.includes('Welcome back')
}

;(async () => {
  const db = await connectDb()
  const one = async (sql, args) => (await db.query(sql, args))[0][0]
  const poll = async (sql, args, ok = (row) => Boolean(row)) => {
    let row
    for (let i = 0; i < 40; i++) {
      row = await one(sql, args)
      if (ok(row)) return row
      await wait(250)
    }
    return row
  }
  const browser = await launchBrowser()
  const errors = []
  const watch = (p) => p.on('pageerror', (e) => errors.push(e.message))
  const signIn = async (page, who, ready = '.sidebar') => {
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
    await page.locator('input[type=email]').fill(`${who}@${DOMAIN}`)
    await page.locator('.password-wrap input').fill(PASSWORD)
    await page.getByRole('button', { name: /^Sign in/ }).click()
    if (who === 'admin') await passTwoStep(page, `admin@${DOMAIN}`, ready)
    await page.waitForSelector(ready, { timeout: 30000 })
  }

  const managerA = (await one('SELECT id FROM users WHERE email = ?', [`managera@${DOMAIN}`])).id
  const agentA1 = (await one('SELECT id FROM users WHERE email = ?', [`agenta1@${DOMAIN}`])).id
  const agentB = (await one('SELECT id FROM users WHERE email = ?', [`agentb@${DOMAIN}`])).id
  const leadA1 = await one("SELECT id, team_id FROM leads WHERE name = 'Test Lead A1'")
  const leadB = await one("SELECT id, team_id FROM leads WHERE name = 'Test Lead B'")
  await db.query("UPDATE leads SET email = 'test.lead.a1@example.com' WHERE id = ?", [leadA1.id])
  // A completed deal in each team, closed now.
  const dealA = randomUUID()
  const dealB = randomUUID()
  const deal = (id, lead, title, agent, team) =>
    db.query(
      "INSERT INTO deals (id, lead_id, title, deal_type, stage, price_aed, commission_pct, commission_aed, agent_share_pct, commission_received_aed, agent_id, team_id, closed_at) VALUES (?, ?, ?, 'secondary', 'completed', 1500000, 2, 30000, 50, 30000, ?, ?, ?)",
      [id, lead, title, agent, team, new Date()],
    )
  await deal(dealA, leadA1.id, 'Test Export Deal A', agentA1, leadA1.team_id)
  await deal(dealB, leadB.id, 'Test Export Deal B', agentB, leadB.team_id)

  try {
    // ===================== Signing out one device keeps the others =====================
    const first = await apiSession('managera')
    const second = await apiSession('managera')
    check('two sign-ins, two devices on record', (await one('SELECT COUNT(*) AS n FROM user_sessions WHERE user_id = ?', [managerA])).n === 2)
    const row = await one('SELECT session_hash, device FROM user_sessions WHERE user_id = ? LIMIT 1', [managerA])
    check('only a hash of the cookie is stored', row.session_hash.length === 64 && !first.includes(row.session_hash) && row.device === 'Safari on iPhone', row.device)
    check('both devices work', (await works(first)) && (await works(second)))
    await fetch(`${BASE}/api/app-auth/logout`, { method: 'POST', headers: { cookie: first } })
    check('signing out on one device ends that device', !(await works(first)))
    check('…and the other device stays signed in', await works(second))

    // ===================== Settings → Security: sign out all other devices =====================
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })).newPage()
    watch(page)
    await signIn(page, 'managera')
    await page.locator('.sidebar nav button', { hasText: 'Settings' }).click()
    await page.getByRole('radio', { name: 'Security' }).click()
    const devices = page.getByRole('region', { name: 'Signed-in devices' })
    await devices.locator('li').nth(1).waitFor({ timeout: 10000 })
    const listed = await devices.locator('li').allInnerTexts()
    check('security: lists this device first, then the phone', listed.length === 2 && listed[0].includes('This device') && listed[1].includes('Safari on iPhone'), listed.join(' | '))
    await page.screenshot({ path: `${OUTPUT_DIR}/live-signed-in-devices.png` })
    page.once('dialog', (d) => d.accept())
    await devices.getByRole('button', { name: 'Sign out all other devices' }).click()
    await devices.getByRole('status').waitFor()
    check('security: other devices signed out', (await devices.getByRole('status').innerText()).includes('Signed out 1 other device'))
    check('the other device’s cookie stops working at once', !(await works(second)))
    check('this device stays signed in', (await devices.locator('li').count()) === 1)
    const endAudit = await one("SELECT summary FROM audit_log WHERE action = 'auth.sessions_end_others' AND actor_id = ?", [managerA])
    check('audited', endAudit && endAudit.summary.includes('signed out 1 other device'))

    // ===================== Accountant's export (manager: their team) =====================
    await page.locator('.sidebar nav button', { hasText: 'Deals' }).click()
    await page.getByRole('button', { name: 'Export for accountant' }).click()
    const dialog = page.getByRole('dialog', { name: 'Export for accountant' })
    const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit' }).format(new Date())
    await dialog.getByLabel('Export period').selectOption(month)
    const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Download Excel file' }).click()])
    check('export: named for the month', download.suggestedFilename() === `svish-accounts-${month}.xlsx`, download.suggestedFilename())
    const text = fs.readFileSync(await download.path()).toString('utf8')
    check('export: an Excel file with the team’s deal', text.startsWith('PK') && text.includes('Test Export Deal A'))
    check('export: never another team’s deal', !text.includes('Test Export Deal B'))
    const exportAudit = await poll("SELECT summary FROM audit_log WHERE action = 'export.accounts' AND actor_id = ?", [managerA])
    check('export: audited', exportAudit && exportAudit.summary.includes('1 deal closed'), exportAudit && exportAudit.summary)
    await page.keyboard.press('Escape')

    // ===================== Agent: email a lead (email app, logged) =====================
    const agent = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    watch(agent)
    await signIn(agent, 'agenta1')
    await agent.locator('.sidebar nav button', { hasText: 'Leads' }).click()
    await agent.locator('.leads-table tbody tr', { hasText: 'Test Lead A1' }).click()
    await agent.locator('.detail-actions .contact-btn--email').click()
    const composer = agent.getByRole('dialog', { name: 'Email Test Lead A1' })
    await composer.getByLabel('Subject').waitFor()
    check('email: not connected on this server, so it opens the email app', await composer.getByRole('button', { name: 'Open email app' }).isVisible())
    await composer.getByLabel('Subject').fill('E2E subject line')
    await composer.getByRole('button', { name: 'Open email app' }).click()
    const logged = await poll("SELECT type, notes, author_id FROM activities WHERE lead_id = ? AND type = 'email'", [leadA1.id])
    check('email: logged on the lead’s timeline', logged && logged.notes.startsWith('Subject: E2E subject line') && logged.author_id === agentA1, JSON.stringify(logged))
    check('agent: no export for the accountant', await (async () => {
      await agent.locator('.sidebar nav button', { hasText: 'Deals' }).click()
      await agent.getByRole('button', { name: '+ New deal' }).waitFor()
      return (await agent.getByRole('button', { name: 'Export for accountant' }).count()) === 0
    })())

    // ===================== Admin: sign someone out everywhere =====================
    const admin = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    watch(admin)
    await signIn(admin, 'admin')
    await admin.locator('.sidebar nav button', { hasText: 'Settings' }).click()
    await admin.getByRole('radio', { name: 'Email' }).click()
    const sending = admin.getByRole('region', { name: 'Email sending' })
    await sending.waitFor()
    check('admin: Settings → Email shows the connection (not connected here)', (await sending.innerText()).includes('Not connected'))
    await admin.locator('.sidebar nav button', { hasText: 'Team' }).click()
    await admin.locator('.team-card[data-member="Test managerA"]').getByRole('button', { name: /View profile/ }).click()
    admin.once('dialog', (d) => d.accept())
    await admin.getByRole('button', { name: 'Sign out everywhere' }).click()
    const done = admin.getByRole('status').filter({ hasText: 'signed out everywhere' })
    await done.waitFor({ timeout: 10000 })
    check('admin: signed the manager out everywhere', (await done.innerText()).includes('Test managerA is signed out everywhere'))
    check('the manager’s devices are gone', (await one('SELECT COUNT(*) AS n FROM user_sessions WHERE user_id = ?', [managerA])).n === 0)
    await page.reload({ waitUntil: 'networkidle' })
    check('the manager’s open browser is back at the sign-in screen', (await page.locator('input[type=email]').count()) === 1)
    const everywhere = await one("SELECT summary FROM audit_log WHERE action = 'auth.sign_out_everywhere' AND entity_id = ?", [managerA])
    check('sign out everywhere: audited', Boolean(everywhere), JSON.stringify(everywhere))
    // They can sign in again straight away.
    await signIn(page, 'managera')
    check('the manager can sign in again', await page.locator('.sidebar').isVisible())

    const relevant = errors.filter((e) => !/favicon/.test(e))
    check('no page errors', relevant.length === 0, relevant.join(' | '))
  } catch (error) {
    check('suite ran to the end', false, error.stack || String(error))
  } finally {
    await db.query('DELETE FROM deals WHERE id IN (?, ?)', [dealA, dealB])
    await db.end()
    await browser.close()
  }
  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
})()
