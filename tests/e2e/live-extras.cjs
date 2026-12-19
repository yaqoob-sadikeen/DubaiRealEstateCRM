// Older closed leads paged from the server, private calendar links, agent
// payouts and two-step sign-in (set-up and codes), against MySQL. Needs
// fixtures (live-fixtures.cjs setup).
//   node --env-file=.env.local <this file>
const { randomUUID } = require('node:crypto')
const { BASE, OUTPUT_DIR, launchBrowser, assertLocalDatabase, connectDb, passTwoStep, totpAt } = require('./lib.cjs')
assertLocalDatabase()

const DOMAIN = 'svish-test.example.com'
const PASSWORD = 'Test-Passw0rd-' + 'svish'
let passed = 0
let failed = 0
const check = (name, ok, detail = '') => {
  ok ? passed++ : failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : '  -> ' + String(detail).slice(0, 400)}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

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
  const signIn = async (page, who, ready) => {
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
    await page.locator('input[type=email]').fill(`${who}@${DOMAIN}`)
    await page.locator('.password-wrap input').fill(PASSWORD)
    await page.getByRole('button', { name: /^Sign in/ }).click()
    if (who === 'admin') await passTwoStep(page, `admin@${DOMAIN}`, ready)
    await page.waitForSelector(ready, { timeout: 30000 })
  }

  // Two won/lost leads last changed long ago (team A), and one for team B.
  const teamA = (await one("SELECT team_id FROM leads WHERE name = 'Test Lead A1'")).team_id
  const teamB = (await one("SELECT team_id FROM leads WHERE name = 'Test Lead B'")).team_id
  const agentA1 = (await one('SELECT id FROM users WHERE email = ?', [`agenta1@${DOMAIN}`])).id
  const agentB = (await one('SELECT id FROM users WHERE email = ?', [`agentb@${DOMAIN}`])).id
  const old = new Date(Date.now() - 220 * 86_400_000)
  const oldLead = async (name, stage, team, agent) => {
    const id = randomUUID()
    await db.query(
      "INSERT INTO leads (id, name, phone, source, stage, currency, team_id, assigned_agent_id, created_at, updated_at) VALUES (?, ?, '+971 500000099', 'Bayut', ?, 'AED', ?, ?, ?, ?)",
      [id, name, stage, team, agent, old, old],
    )
    return id
  }
  const oldWin = await oldLead('Test Old Win', 'won', teamA, agentA1)
  await oldLead('Test Old Loss', 'lost', teamA, agentA1)
  await oldLead('Test Old Other Team', 'won', teamB, agentB)
  // A completed deal for agentA1 with the commission received, and a viewing next week.
  const dealId = randomUUID()
  await db.query(
    "INSERT INTO deals (id, lead_id, title, deal_type, stage, price_aed, commission_pct, commission_aed, agent_share_pct, commission_received_aed, agent_id, team_id, closed_at) VALUES (?, ?, 'Test Deal Palm 9', 'secondary', 'completed', 1000000, 2, 20000, 50, 20000, ?, ?, ?)",
    [dealId, oldWin, agentA1, teamA, new Date()],
  )
  const testLeadA1 = (await one("SELECT id FROM leads WHERE name = 'Test Lead A1'")).id
  await db.query(
    "INSERT INTO viewings (id, lead_id, location, scheduled_at, agent_id, team_id, status) VALUES (?, ?, 'Test Viewing Marina Gate', ?, ?, ?, 'scheduled')",
    [randomUUID(), testLeadA1, new Date(Date.now() + 5 * 86_400_000), agentA1, teamA],
  )

  try {
    // ===================== Manager: older closed leads =====================
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    watch(page)
    await signIn(page, 'managera', '.sidebar')
    await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()
    await page.locator('.leads-table').waitFor()
    check('older closed leads are not loaded up front', (await page.locator('.leads-table tbody tr', { hasText: 'Test Old Win' }).count()) === 0)
    const olderTab = page.locator('.saved-tabs button', { hasText: 'Older closed' })
    check('leads: an "Older closed" tab with its count', (await olderTab.innerText()).replace(/\s+/g, ' ').includes('Older closed 2'), await olderTab.innerText())
    await olderTab.click()
    await page.locator('.leads-table tbody tr', { hasText: 'Test Old' }).first().waitFor({ timeout: 10000 })
    const olderNames = await page.locator('.leads-table tbody tr .name-cell strong').allInnerTexts()
    check('older tab: this team’s older won and lost leads, from the server', olderNames.sort().join('|') === 'Test Old Loss|Test Old Win', olderNames.join('|'))
    await page.getByRole('textbox', { name: 'Search leads' }).fill('Old Loss')
    await page.waitForFunction(() => document.querySelectorAll('.leads-table tbody tr').length === 1, null, { timeout: 10000 })
    check('older tab: search runs on the server', (await page.locator('.leads-table tbody tr .name-cell strong').allInnerTexts()).join() === 'Test Old Loss')
    await page.getByRole('textbox', { name: 'Search leads' }).fill('')
    await page.locator('.leads-table tbody tr', { hasText: 'Test Old Win' }).click()
    await page.getByRole('button', { name: '‹ Back to leads' }).waitFor({ timeout: 10000 })
    check('older tab: an older lead opens', (await page.locator('.detail-header').innerText()).includes('Test Old Win'))
    await page.screenshot({ path: `${OUTPUT_DIR}/live-older-lead.png` })

    // Reports for all time include them.
    await page.locator('.sidebar nav button', { hasText: 'Reports' }).click()
    await page.getByRole('radio', { name: 'All time' }).click()
    await page.getByRole('status').filter({ hasText: 'Loading older' }).waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
    const lostSection = page.locator('section', { has: page.getByRole('heading', { name: 'Why leads were lost' }) })
    check('reports (all time): older lost leads are counted', !(await lostSection.innerText()).includes('No lost leads'), (await lostSection.innerText()).slice(0, 120))

    // ===================== Manager: agent payout =====================
    await page.locator('.sidebar nav button', { hasText: 'Deals' }).click()
    await page.getByRole('combobox', { name: 'Deal stage' }).selectOption('completed')
    await page.locator('button', { hasText: 'Test Deal Palm 9' }).click()
    const payouts = page.getByRole('region', { name: 'Agent payouts' })
    await payouts.getByRole('button', { name: '+ Record payout' }).click()
    const form = page.getByRole('dialog', { name: 'Record payout' })
    check('payout: suggests the agent’s share received', (await form.getByLabel('Amount (AED)').inputValue()) === '10000')
    await form.getByLabel('Reference').fill('TEST-TRF-77')
    await form.getByRole('button', { name: 'Save payout' }).click()
    const saved = await poll('SELECT amount_aed, reference, agent_id FROM commission_payouts WHERE deal_id = ?', [dealId])
    check('payout: saved for the deal’s agent', saved && Number(saved.amount_aed) === 10000 && saved.reference === 'TEST-TRF-77' && saved.agent_id === agentA1, JSON.stringify(saved))
    const payAudit = await one("SELECT summary FROM audit_log WHERE action = 'deal.payout' AND entity_id = ?", [dealId])
    check('payout: audited', payAudit && payAudit.summary.includes('10,000'))
    await page.keyboard.press('Escape')

    // ===================== Agent: calendar link =====================
    const agent = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    watch(agent)
    await signIn(agent, 'agenta1', '.sidebar')
    await agent.locator('.sidebar nav button', { hasText: 'Settings' }).click()
    await agent.getByRole('radio', { name: 'Calendar' }).click()
    const cal = agent.getByRole('region', { name: 'Calendar link' })
    await cal.getByRole('button', { name: 'Make my calendar link' }).click()
    const linkText = (await cal.getByLabel('Calendar link').innerText()).trim()
    check('calendar: a private link is shown once', /\/api\/calendar\/cal_[A-Za-z0-9_-]{32}\.ics$/.test(linkText), linkText.replace(/cal_.*/, 'cal_…'))
    check('calendar: Google Calendar subscribe button', (await cal.getByRole('link', { name: 'Add to Google Calendar' }).getAttribute('href')).includes('calendar.google.com'))
    const stored = await one('SELECT token_hash FROM calendar_feeds WHERE user_id = ?', [agentA1])
    check('calendar: only a hash is stored', stored && !linkText.includes(stored.token_hash))
    const feed = await fetch(linkText)
    const ics = await feed.text()
    check('calendar: the link serves a calendar', feed.ok && (feed.headers.get('content-type') || '').includes('text/calendar'))
    check('calendar: with their viewing', ics.includes('Test Viewing Marina Gate') && ics.includes('Test Lead A1'))
    check('calendar: nothing private (no notes, budgets or phone numbers)', !/\+971|budget|AED/i.test(ics))
    await agent.screenshot({ path: `${OUTPUT_DIR}/live-calendar-link.png` })
    agent.once('dialog', (d) => d.accept())
    await cal.getByRole('button', { name: 'Turn off' }).click()
    await cal.getByRole('button', { name: 'Make my calendar link' }).waitFor()
    check('calendar: turned off, the link stops working', (await fetch(linkText)).status === 404)

    // Agent's payouts on the Deals page.
    await agent.locator('.sidebar nav button', { hasText: 'Deals' }).click()
    const mine = agent.getByRole('region', { name: 'Commission payouts' })
    await mine.waitFor()
    check('agent: sees their own payout', (await mine.innerText()).includes('AED 10,000'))

    // ===================== Admin: two-step sign-in =====================
    const admin = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    watch(admin)
    await admin.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
    await admin.locator('input[type=email]').fill(`admin@${DOMAIN}`)
    await admin.locator('.password-wrap input').fill(PASSWORD)
    await admin.getByRole('button', { name: /^Sign in/ }).click()
    const twoStep = admin.getByRole('form', { name: 'Two-step sign-in' })
    await twoStep.waitFor({ timeout: 30000 })
    check('admin: asked for a code after the password', (await twoStep.innerText()).includes('Enter your code'))
    await twoStep.getByLabel('Two-step code').fill('000000')
    await twoStep.getByRole('button', { name: /^Continue/ }).click()
    check('admin: a wrong code is refused', (await twoStep.locator('.login-error').innerText()).includes('didn’t work'))
    await twoStep.screenshot({ path: `${OUTPUT_DIR}/live-two-step-code.png` })
    await twoStep.getByRole('button', { name: 'Sign out' }).click()
    await admin.getByRole('button', { name: /^Sign in/ }).waitFor()

    // First-time set-up: QR code and key, then the first code, then recovery codes.
    await db.query('UPDATE users SET mfa_secret = NULL, mfa_enabled_at = NULL, mfa_recovery_codes = NULL, mfa_last_step = NULL WHERE email = ?', [`admin@${DOMAIN}`])
    await admin.locator('input[type=email]').fill(`admin@${DOMAIN}`)
    await admin.locator('.password-wrap input').fill(PASSWORD)
    await admin.getByRole('button', { name: /^Sign in/ }).click()
    await twoStep.getByAltText('QR code for your authenticator app').waitFor({ timeout: 30000 }).catch(async (error) => {
      await admin.screenshot({ path: `${OUTPUT_DIR}/live-two-step-setup-failed.png` })
      throw error
    })
    const key = (await twoStep.getByLabel('Setup key').innerText()).replace(/\s/g, '')
    check('setup: shows a QR code and a key to type', /^[A-Z2-7]{32}$/.test(key))
    await twoStep.screenshot({ path: `${OUTPUT_DIR}/live-two-step-setup.png` })
    const enrolled = await one('SELECT mfa_secret FROM users WHERE email = ?', [`admin@${DOMAIN}`])
    check('setup: the key is stored encrypted', enrolled.mfa_secret.startsWith('v1.') && !enrolled.mfa_secret.includes(key))
    await twoStep.getByLabel('Two-step code').fill(totpAt(key, Math.floor(Date.now() / 30000)))
    await twoStep.getByRole('button', { name: 'Turn on and continue' }).click()
    const codes = twoStep.getByRole('list', { name: 'Recovery codes' })
    await codes.waitFor({ timeout: 15000 })
    check('setup: ten recovery codes, shown once', (await codes.locator('li').count()) === 10)
    await twoStep.getByRole('button', { name: /I’ve saved them/ }).click()
    await admin.waitForSelector('.sidebar', { timeout: 30000 })
    check('setup: then the admin is signed in', true)
    const on = await one('SELECT mfa_enabled_at, mfa_recovery_codes FROM users WHERE email = ?', [`admin@${DOMAIN}`])
    check('setup: two-step is on, recovery codes stored as hashes', on.mfa_enabled_at && JSON.parse(JSON.stringify(on.mfa_recovery_codes)).length === 10)
    const enabledAudit = await one("SELECT summary FROM audit_log WHERE action = 'auth.mfa_enabled' ORDER BY created_at DESC LIMIT 1")
    check('setup: audited', enabledAudit && enabledAudit.summary.includes('turned on two-step'))
    await admin.locator('.sidebar nav button', { hasText: 'Settings' }).click()
    await admin.getByRole('radio', { name: 'Security' }).click()
    const sec = admin.getByRole('region', { name: 'Two-step sign-in' })
    admin.once('dialog', (d) => d.accept())
    await sec.getByRole('button', { name: 'Make new recovery codes' }).click()
    await sec.getByRole('list', { name: 'Recovery codes' }).waitFor({ timeout: 10000 })
    check('settings: new recovery codes can be made', (await sec.getByRole('list', { name: 'Recovery codes' }).locator('li').count()) === 10)

    // ===================== Manager on the phone: older closed chip =====================
    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage()
    watch(phone)
    await signIn(phone, 'managera', '.m-bottom-nav')
    await phone.locator('.m-bottom-nav button', { hasText: 'Leads' }).click()
    await phone.locator('.m-view-chips button', { hasText: 'Older closed' }).click()
    await phone.locator('.m-older-leads .m-lead-card', { hasText: 'Test Old' }).first().waitFor({ timeout: 10000 })
    check('phone: older closed leads load from the server', (await phone.locator('.m-older-leads .m-lead-card').count()) === 2)
    await phone.locator('.m-older-leads .m-lead-card', { hasText: 'Test Old Win' }).click()
    await phone.locator('.m-detail-header').waitFor({ timeout: 10000 })
    check('phone: an older lead opens', (await phone.locator('.m-detail-header').innerText()).includes('Test Old Win'))
    await phone.screenshot({ path: `${OUTPUT_DIR}/live-older-phone.png` })

    const relevant = errors.filter((e) => !/favicon/.test(e))
    check('no page errors', relevant.length === 0, relevant.join(' | '))
  } catch (error) {
    check('suite ran to the end', false, error.stack || String(error))
  } finally {
    await db.query("DELETE FROM commission_payouts WHERE deal_id = ?", [dealId])
    await db.query("DELETE FROM deals WHERE id = ?", [dealId])
    await db.end()
    await browser.close()
  }
  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
})()
