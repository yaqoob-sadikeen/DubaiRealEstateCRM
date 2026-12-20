// The experience round against MySQL and Firebase: @mentions (saved, shown in the
// colleague's bell), quiet hours, "Move to tomorrow", the automatic follow-up line
// (Stop / Restart), placeholders while loading and changes that show at once, the
// brochure with a real photo, pull-to-refresh on the phone, the new sign-in alert
// with "This wasn't me", and the admin's Follow-ups and System health.
// Needs fixtures (live-fixtures.cjs setup).
//   node --env-file=.env.local <this file>
const fs = require('fs')
const path = require('path')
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

/** Signs in through Firebase and the app's session route (no browser, so no device cookie). */
async function apiSignIn(key) {
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `${key}@${DOMAIN}`, password: PASSWORD, returnSecureToken: true }),
  })
  const { idToken } = await res.json()
  const session = await fetch(`${BASE}/api/app-auth/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile' },
    body: JSON.stringify({ idToken }),
  })
  const cookies = session.headers.getSetCookie?.() ?? []
  return {
    session: cookies.map((c) => c.split(';')[0]).find((c) => c.startsWith('fb-session=') && c.length > 12) ?? '',
    device: cookies.find((c) => c.startsWith('svish-device=')) ?? '',
  }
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
  const leadA1 = await one("SELECT id, team_id FROM leads WHERE name = 'Test Lead A1'")
  const storageRoot = path.resolve(process.env.STORAGE_DIR || path.join(process.cwd(), 'storage'))
  const propertyId = randomUUID()
  const photoId = randomUUID()

  try {
    // ===================== New sign-in alert =====================
    const firstApi = await apiSignIn('agenta1')
    check('sign-in: each browser gets a long-lived device cookie (httpOnly)', /HttpOnly/i.test(firstApi.device) && /Max-Age=\d{7,}/.test(firstApi.device), firstApi.device.slice(0, 60))
    const known = await one('SELECT COUNT(*) AS n FROM known_devices WHERE user_id = ?', [agentA1])
    check('sign-in: the first browser is remembered (only a hash)', known.n === 1)
    const firstSession = await one('SELECT new_device FROM user_sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1', [agentA1])
    check('sign-in: the very first browser is not announced', firstSession.new_device === 0)
    await apiSignIn('agenta1')
    const stranger = await one('SELECT id, new_device FROM user_sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1', [agentA1])
    check('sign-in: another browser counts as a new device', stranger.new_device === 1)
    const alertAudit = await poll("SELECT summary FROM audit_log WHERE action = 'auth.new_device' AND actor_id = ?", [agentA1])
    check('sign-in: the new device is audited (they were alerted)', alertAudit && alertAudit.summary.includes('new device'), alertAudit && alertAudit.summary)

    // ===================== Agent desktop: mentions, follow-up line, loading, move overdue =====================
    const agentCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const agent = await agentCtx.newPage()
    watch(agent)
    await signIn(agent, 'agenta1')
    // "This wasn't me": the link from the alert picks out that sign-in.
    await agent.goto(`${BASE}/?open=security&session=${stranger.id}`, { waitUntil: 'networkidle' })
    await agent.waitForSelector('.sidebar')
    const devices = agent.getByRole('region', { name: 'Signed-in devices' })
    const notMe = devices.getByRole('button', { name: /This wasn’t me/ })
    await notMe.waitFor({ timeout: 15000 }).catch(() => {})
    check('alert link: opens Settings → Security with that device picked out', (await notMe.count()) === 1 && (await devices.locator('.signed-in-devices__picked').innerText()).includes('New device'))
    await agent.screenshot({ path: `${OUTPUT_DIR}/live-not-me.png` })
    await notMe.click()
    await devices.getByText('Now change your password').waitFor({ timeout: 10000 }).catch(() => {})
    check('"This wasn’t me": the device is signed out', !(await one('SELECT id FROM user_sessions WHERE id = ?', [stranger.id])))
    check('"This wasn’t me": audited', Boolean(await poll("SELECT id FROM audit_log WHERE action = 'auth.not_me' AND actor_id = ?", [agentA1])))

    // A first contact just now: the automatic follow-up line appears.
    await db.query(
      "INSERT INTO activities (id, summary, type, notes, occurred_at, lead_id, author_id, team_id) VALUES (?, 'Call logged', 'call', 'No answer', ?, ?, ?, ?)",
      [randomUUID(), new Date(), leadA1.id, agentA1, leadA1.team_id],
    )
    // An overdue task to move.
    const overdueTask = randomUUID()
    await db.query("INSERT INTO crm_tasks (id, title, assignee_id, team_id, due_at, status) VALUES (?, 'Test overdue task', ?, ?, ?, 'open')", [
      overdueTask,
      agentA1,
      leadA1.team_id,
      new Date(Date.now() - 26 * 60 * 60 * 1000),
    ])
    await agent.goto(BASE, { waitUntil: 'networkidle' })
    await agent.waitForSelector('.sidebar')
    await agent.locator('.sidebar nav button', { hasText: 'Leads' }).click()
    // Slow the server down a little to see the placeholders and the instant stage change.
    let slow = false
    await agent.route('**/*', async (route) => {
      if (slow && route.request().method() === 'POST' && route.request().headers()['next-action']) await wait(1500)
      await route.continue()
    })
    slow = true
    await agent.locator('.leads-table tbody tr', { hasText: 'Test Lead A1' }).click()
    await agent.getByRole('status', { name: 'Loading history' }).waitFor({ timeout: 3000 }).catch(() => {})
    check('loading: the timeline shows placeholder outlines, not “Loading…”', (await agent.getByRole('status', { name: 'Loading history' }).count()) === 1)
    const stage = agent.getByLabel('Stage', { exact: true })
    await stage.waitFor()
    await stage.selectOption('Qualified')
    await wait(200)
    check('instant: a stage change shows at once, before the server answers', (await stage.inputValue()) === 'Qualified')
    await agent.waitForTimeout(2000)
    slow = false
    check('instant: …and is saved', (await poll('SELECT stage FROM leads WHERE id = ?', [leadA1.id], (row) => row.stage === 'qualified')).stage === 'qualified')
    const line = agent.locator('.follow-up-status')
    await line.waitFor({ timeout: 10000 }).catch(() => {})
    check('follow-ups: the lead shows when the automatic reminder is due', /Automatic follow-up reminder .*\(day 2\) unless the client replies/.test(await line.innerText().catch(() => '')), await line.innerText().catch(() => ''))
    await line.getByRole('button', { name: 'Stop' }).click()
    await line.getByText('Automatic follow-ups stopped for this lead').waitFor({ timeout: 5000 }).catch(() => {})
    check('follow-ups: Stop', Boolean(await poll("SELECT id FROM follow_up_runs WHERE lead_id = ? AND step = 'stopped'", [leadA1.id])))
    await line.getByRole('button', { name: 'Restart' }).click()
    await agent.waitForTimeout(800)
    check('follow-ups: Restart', !(await one("SELECT id FROM follow_up_runs WHERE lead_id = ? AND step = 'stopped'", [leadA1.id])))
    // Mention the manager.
    const note = agent.getByRole('combobox', { name: 'Notes' })
    await agent.getByLabel('Activity type').selectOption('note')
    await note.click()
    await note.pressSequentially('@Test m')
    const options = await agent.getByRole('listbox', { name: 'Mention a colleague' }).getByRole('option').allInnerTexts()
    check('mention: suggests the team’s manager (and never agents of other teams)', options.some((o) => o.includes('Test managerA')) && !options.some((o) => o.includes('managerB')), options.join(' | '))
    await agent.getByRole('option', { name: /Test managerA/ }).click()
    await note.pressSequentially('please call him before 5')
    await agent.getByRole('button', { name: 'Add activity' }).click()
    const mention = await poll('SELECT user_id FROM lead_mentions WHERE lead_id = ?', [leadA1.id])
    check('mention: saved for the manager', mention && mention.user_id === managerA)
    const mentionAudit = await one("SELECT summary FROM audit_log WHERE action = 'lead.mention' AND actor_id = ?", [agentA1])
    check('mention: audited without the note', mentionAudit && mentionAudit.summary.includes('Test managerA') && !mentionAudit.summary.includes('before 5'))
    // Move the overdue task.
    await agent.locator('.back-btn').click()
    await agent.locator('.sidebar nav button', { hasText: 'Tasks' }).click()
    await agent.getByRole('button', { name: /^Move .* to tomorrow$/ }).click()
    await agent.locator('.desktop-toast').waitFor()
    const moved = await poll('SELECT due_at FROM crm_tasks WHERE id = ?', [overdueTask], (row) => new Date(row.due_at).getTime() > Date.now())
    check('move overdue: the task is due tomorrow', new Date(moved.due_at).getTime() > Date.now())
    await agentCtx.close()

    // ===================== Manager: the mention in the bell, quiet hours =====================
    const managerCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const manager = await managerCtx.newPage()
    watch(manager)
    await signIn(manager, 'managera')
    await manager.locator('.notification, [aria-label^="Notifications"]').first().click()
    const bell = manager.getByText('Test agentA1 mentioned you')
    await bell.waitFor({ timeout: 10000 }).catch(() => {})
    check('mention: shows in the colleague’s bell with the note', (await bell.count()) > 0 && (await manager.getByText(/please call him before 5/).count()) > 0)
    await manager.screenshot({ path: `${OUTPUT_DIR}/live-mention-bell.png` })
    await manager.keyboard.press('Escape')
    await manager.mouse.click(700, 600)
    await manager.locator('.sidebar nav button', { hasText: 'Settings' }).click()
    await manager.getByRole('radio', { name: 'Notifications' }).click()
    await manager.getByText('Pause notifications at night and on days off').click()
    await manager.getByLabel('Quiet from').fill('21:30')
    await manager.locator('.quiet-day', { hasText: 'Fri' }).click()
    await manager.getByRole('button', { name: 'Save quiet hours' }).click()
    const quiet = await poll('SELECT quiet_hours FROM users WHERE id = ?', [managerA], (row) => row && row.quiet_hours)
    const stored = typeof quiet.quiet_hours === 'string' ? JSON.parse(quiet.quiet_hours) : quiet.quiet_hours
    check('quiet hours: saved for the person', stored && stored.on === true && stored.from === '21:30' && stored.daysOff.join() === '5', JSON.stringify(stored))
    await manager.screenshot({ path: `${OUTPUT_DIR}/live-quiet-hours.png`, fullPage: true })
    await managerCtx.close()

    // ===================== Brochure with a real photo =====================
    await db.query(
      "INSERT INTO properties (id, title, area, property_type, bedrooms, price_aed, market, status, permit_number, description, created_by_id) VALUES (?, 'E2E Property Brochure', 'Dubai Hills', 'villa', 4, 7200000, 'ready', 'available', '7110000001', 'A family villa on the park.', ?)",
      [propertyId, managerA],
    )
    // A real JPEG photo, made by the browser.
    const painter = await (await browser.newContext()).newPage()
    const jpeg = await painter.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 1600
      canvas.height = 1000
      const context = canvas.getContext('2d')
      const gradient = context.createLinearGradient(0, 0, 1600, 1000)
      gradient.addColorStop(0, '#4a7bb7')
      gradient.addColorStop(1, '#d9c39a')
      context.fillStyle = gradient
      context.fillRect(0, 0, 1600, 1000)
      return canvas.toDataURL('image/jpeg', 0.85).split(',')[1]
    })
    const bytes = Buffer.from(jpeg, 'base64')
    fs.mkdirSync(path.join(storageRoot, 'property-photos'), { recursive: true })
    fs.writeFileSync(path.join(storageRoot, 'property-photos', photoId), bytes)
    await db.query("INSERT INTO property_photos (id, property_id, storage_key, mime_type, file_size, sort_order) VALUES (?, ?, ?, 'image/jpeg', ?, 0)", [
      photoId,
      propertyId,
      `property-photos/${photoId}`,
      bytes.length,
    ])
    const sellerCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
    const seller = await sellerCtx.newPage()
    watch(seller)
    await signIn(seller, 'managera')
    await seller.locator('.sidebar nav button', { hasText: 'Properties' }).click()
    await seller.getByText('E2E Property Brochure').first().click()
    await seller.getByRole('dialog', { name: 'E2E Property Brochure' }).getByRole('button', { name: 'Brochure' }).click()
    const brochure = seller.getByRole('dialog', { name: /^Brochure/ })
    await brochure.getByRole('button', { name: 'Download PDF' }).waitFor({ timeout: 30000 })
    const [download] = await Promise.all([seller.waitForEvent('download'), brochure.getByRole('button', { name: 'Download PDF' }).click()])
    const pdf = fs.readFileSync(await download.path())
    const pdfText = pdf.toString('latin1')
    const widths = [...pdfText.matchAll(/\/Subtype \/Image \/Width (\d+)/g)].map((m) => Number(m[1]))
    check('brochure: the logo and the property photo, sharp enough to print', widths.length === 2 && Math.max(...widths) >= 1000, widths.join(','))
    check('brochure: the permit number and the agent’s email', pdfText.includes('(Permit no. 7110000001) Tj') && pdfText.includes(`managera@${DOMAIN}`))
    // The 1600 px original is cropped and redrawn at the brochure's size (which also drops its metadata).
    check('brochure: the photo is redrawn, not copied as uploaded', !widths.includes(1600) && !pdf.includes(bytes.subarray(bytes.length - 256)), widths.join(','))
    fs.writeFileSync(`${OUTPUT_DIR}/live-brochure.pdf`, pdf)
    await sellerCtx.close()

    // ===================== Phone: pull to refresh brings new data =====================
    const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    const phone = await phoneCtx.newPage()
    watch(phone)
    await signIn(phone, 'agenta1', '.m-bottom-nav')
    check('phone: "Updated just now" under the top bar', (await phone.locator('.m-updated').innerText()).includes('Updated just now'))
    const freshLead = randomUUID()
    await db.query(
      "INSERT INTO leads (id, name, phone, source, stage, currency, team_id, assigned_agent_id) VALUES (?, 'Test Lead Pulled', '+971 500000009', 'Bayut', 'new', 'AED', ?, ?)",
      [freshLead, leadA1.team_id, agentA1],
    )
    await phone.getByRole('button', { name: 'Leads' }).click()
    check('phone: the new lead isn’t on screen yet', (await phone.getByText('Test Lead Pulled').count()) === 0)
    await phone.evaluate(() => {
      const at = (y) => new Touch({ identifier: 1, target: document.body, clientX: 200, clientY: y })
      const fire = (type, touches) => document.body.dispatchEvent(new TouchEvent(type, { touches, bubbles: true }))
      window.scrollTo(0, 0)
      fire('touchstart', [at(150)])
      fire('touchmove', [at(360)])
      fire('touchend', [])
    })
    await phone.getByText('Test Lead Pulled').first().waitFor({ timeout: 10000 }).catch(() => {})
    check('phone: pulling down loads it', (await phone.getByText('Test Lead Pulled').count()) > 0)
    await phoneCtx.close()

    // ===================== Admin: System health and Follow-ups =====================
    const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const admin = await adminCtx.newPage()
    watch(admin)
    await signIn(admin, 'admin')
    await admin.locator('.sidebar nav button', { hasText: 'Settings' }).click()
    await admin.getByRole('radio', { name: 'System health' }).click()
    const health = admin.getByRole('region', { name: 'System health' })
    await health.getByText('Database').waitFor({ timeout: 20000 })
    const healthText = await health.innerText()
    check('system health: database, sign-in and the two-step key are working', /Database\s+Working/.test(healthText) && /Sign-in \(Firebase\)\s+Working/.test(healthText) && /Two-step sign-in key\s+Working/.test(healthText), healthText.slice(0, 300))
    check('system health: push and the reminder timer are checked', healthText.includes('Push notifications') && healthText.includes('Reminder timer'))
    check('system health: never shows a secret value', !healthText.includes(process.env.VAPID_PRIVATE_KEY || '§') && !healthText.includes(process.env.MFA_SECRET_KEY || '§'))
    await admin.screenshot({ path: `${OUTPUT_DIR}/live-system-health.png`, fullPage: true })
    await adminCtx.close()
  } catch (error) {
    check('suite ran without crashing', false, error.stack || error.message)
  } finally {
    await db.query('DELETE FROM property_photos WHERE id = ?', [photoId]).catch(() => {})
    await db.query('DELETE FROM properties WHERE id = ?', [propertyId]).catch(() => {})
    fs.rmSync(path.join(storageRoot, 'property-photos', photoId), { force: true })
    await browser.close()
    await db.end()
  }
  check('no page errors', errors.length === 0, errors.join(' | '))
  console.log(`\n${passed}/${passed + failed} checks passed`)
  process.exit(failed ? 1 : 0)
})()
