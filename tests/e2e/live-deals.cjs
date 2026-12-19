// Phase 3 end-to-end test: deals and commission, payment schedules, KYC, goAML
// flag, reports, property photos, "add to calendar" and offline mode, on desktop
// and mobile, checked against MySQL. Needs fixtures from live-fixtures.cjs (setup).
//   node --env-file=.env.local <this file>
const { BASE, OUTPUT_DIR, launchBrowser, assertLocalDatabase, connectDb, passTwoStep } = require('./lib.cjs')
assertLocalDatabase()
const fs = require('fs')
const path = require('path')
const { randomUUID } = require('crypto')

const DOMAIN = 'svish-test.example.com'
const PASSWORD = 'Test-Passw0rd-' + 'svish'
const DEAL = 'E2E Deal Marina 1204'
const PROPERTY = 'E2E Property Photos'
// A 1×1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
let passed = 0
let failed = 0
const check = (name, ok, detail = '') => {
  ok ? passed++ : failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : '  -> ' + String(detail).slice(0, 300)}`)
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
  const lead = await one("SELECT id, team_id FROM leads WHERE name = 'Test Lead A1'")
  const agentA1 = await one('SELECT id FROM users WHERE email = ?', [`agenta1@${DOMAIN}`])
  // A scheduled viewing tomorrow, for "add to calendar".
  await db.query(
    "INSERT INTO viewings (id, lead_id, location, scheduled_at, agent_id, team_id, status) VALUES (?, ?, 'Emaar sales centre, Downtown', NOW(3) + INTERVAL 1 DAY, ?, ?, 'scheduled')",
    [randomUUID(), lead.id, agentA1.id, lead.team_id],
  )
  const pngPath = path.join(OUTPUT_DIR, 'e2e-photo.png')
  fs.writeFileSync(pngPath, PNG)

  const browser = await launchBrowser()
  const errors = []
  const watch = (p) => p.on('pageerror', (e) => errors.push(e.message))
  const signIn = async (page, who) => {
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
    await page.locator('input[type=email]').fill(`${who}@${DOMAIN}`)
    await page.locator('.password-wrap input').fill(PASSWORD)
    await page.getByRole('button', { name: /^Sign in/ }).click()
    if (who === 'admin') await passTwoStep(page, `admin@${DOMAIN}`)
  }

  // ============================ AGENT (desktop) ============================
  const actx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const agent = await actx.newPage()
  watch(agent)
  await signIn(agent, 'agenta1')
  await agent.waitForSelector('.sidebar', { timeout: 30000 })
  const nav = await agent.locator('.sidebar nav').innerText()
  check('sidebar has Deals and Reports', /deals/i.test(nav) && /reports/i.test(nav))
  await agent.locator('.sidebar nav button', { hasText: 'Leads' }).click()
  await agent.locator('.leads-table tbody tr', { hasText: 'Test Lead A1' }).click()
  await agent.waitForSelector('.detail-header')

  // Convert the lead into a deal from the bottom of the lead; agents get standard terms.
  check('the stage list has no "Won" to pick by hand', !(await agent.getByLabel('Stage', { exact: true }).locator('option').allTextContents()).includes('Won'))
  await agent.locator('.convert-deal').getByRole('button', { name: 'Convert to deal' }).click()
  const form = agent.getByRole('dialog', { name: 'Convert Test Lead A1 to a deal' })
  check('agents don’t get commission fields', (await form.getByLabel('Commission (%)').count()) === 0 && (await form.innerText()).includes('your manager sets the terms'))
  await form.getByLabel('Deal title').fill(DEAL)
  await form.getByLabel('Price (AED)').fill('2400000')
  await form.getByRole('button', { name: 'Convert to deal' }).click()
  const deal = await poll('SELECT * FROM deals WHERE title = ?', [DEAL])
  check(
    'deal saved with standard 2% commission and the agent',
    deal && Number(deal.commission_pct) === 2 && Number(deal.commission_aed) === 48000 && deal.agent_id === agentA1.id && deal.stage === 'reserved',
    JSON.stringify(deal),
  )
  check('converting to a deal marks the lead Won', (await poll('SELECT stage FROM leads WHERE id = ?', [lead.id], (r) => r?.stage === 'won'))?.stage === 'won')
  const dealDialog = agent.getByRole('dialog', { name: DEAL })
  await dealDialog.waitFor()
  check('new deal opens with a KYC warning', (await dealDialog.innerText()).includes('KYC checklist isn’t complete'))
  check('agents can’t delete deals', (await dealDialog.getByRole('button', { name: 'Delete' }).count()) === 0)

  // Payment schedule: an overdue instalment shows in the bell.
  await dealDialog.getByRole('button', { name: '+ Add payment' }).click()
  const pay = agent.getByRole('dialog', { name: 'Add payment' })
  await pay.getByLabel('What it’s for').fill('Booking deposit 10%')
  await pay.getByLabel('Amount (AED)').fill('240000')
  await pay.getByLabel('Due date').fill('2026-01-15')
  await pay.getByRole('button', { name: 'Save payment' }).click()
  const payment = await poll('SELECT * FROM booking_payments WHERE deal_id = ?', [deal.id])
  check('payment saved on the deal', payment && Number(payment.amount) === 240000 && payment.status === 'pending' && payment.lead_id === lead.id)
  await dealDialog.getByRole('button', { name: 'Close' }).last().click()
  await agent.getByRole('button', { name: /^Notifications/ }).click()
  check('bell reminds about the overdue client payment', (await agent.locator('.desktop-notifications').innerText()).includes('Client payment overdue'))
  await agent.keyboard.press('Escape')
  await agent.getByRole('button', { name: /^Notifications/ }).click().catch(() => undefined)

  // KYC checklist.
  const kyc = agent.locator('.info-card', { hasText: 'Compliance (KYC)' })
  for (const label of ['ID checked', 'Proof of address', 'Source of funds', 'PEP screening', 'Sanctions screening']) {
    await kyc.getByRole('checkbox', { name: new RegExp(label) }).check()
  }
  await kyc.getByLabel('Risk level').selectOption('low')
  await kyc.getByPlaceholder('e.g. Salary and savings').fill('Salary and savings')
  await kyc.getByRole('button', { name: 'Save KYC' }).click()
  const record = await poll('SELECT * FROM kyc_records WHERE lead_id = ?', [lead.id])
  const checks = record && (typeof record.checks === 'string' ? JSON.parse(record.checks) : record.checks)
  check('KYC saved with all five checks, by the agent', checks && Object.keys(checks).length === 5 && checks['id-document'].by === 'Test agentA1' && record.risk_level === 'low')
  await kyc.getByText('KYC complete').waitFor({ timeout: 10000 })
  const dealsCard = agent.locator('.info-card').filter({ has: agent.locator('h2, h3', { hasText: /^Deals$/ }) }).first()
  check('deal no longer shows "KYC incomplete"', (await dealsCard.innerText()).includes(DEAL) && !(await dealsCard.innerText()).includes('KYC incomplete'))

  // The client's ID (typed here; the phone can also read it from a photo: demo-mobile-day.cjs).
  await kyc.getByLabel('ID type').selectOption('emirates-id')
  await kyc.getByLabel('ID number').fill('784-1990-12345')
  await kyc.getByRole('button', { name: 'Save KYC' }).click()
  await kyc.getByText('An Emirates ID number has 15 digits and starts with 784.').waitFor({ timeout: 10000 })
  check('a short Emirates ID number is refused by the server', true)
  const soon = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10)
  await kyc.getByLabel('ID number').fill('784 1990 1234567 1')
  await kyc.getByLabel('Expiry date').fill(soon)
  await kyc.getByLabel('Date of birth').fill('1990-03-15')
  await kyc.getByLabel('Nationality on ID').fill('ind')
  await kyc.getByRole('button', { name: 'Save KYC' }).click()
  const withId = await poll('SELECT * FROM kyc_records WHERE lead_id = ?', [lead.id], (row) => row && row.id_number)
  check(
    'ID details saved, Emirates ID number formatted',
    withId &&
      withId.id_type === 'emirates-id' &&
      withId.id_number === '784-1990-1234567-1' &&
      withId.id_expiry === soon &&
      withId.date_of_birth === '1990-03-15' &&
      withId.id_nationality === 'IND',
    withId && [withId.id_type, withId.id_number, withId.id_expiry, withId.date_of_birth, withId.id_nationality].join(' | '),
  )
  check('KYC still complete with the ID added', withId && withId.risk_level === 'low')
  await kyc.getByText(/ID expires in (19|20) days/).waitFor({ timeout: 10000 })
  check('an ID expiring soon is flagged', true)
  const idAudit = await poll(
    "SELECT summary, changes FROM audit_log WHERE action = 'lead.kyc' AND entity_id = ? AND JSON_EXTRACT(changes, '$.idDetails') IS NOT NULL",
    [lead.id],
  )
  check('audit log records the ID change but never the number or dates', idAudit && !/1234567|1990-03-15/.test(JSON.stringify(idAudit)))

  // Add to calendar on the scheduled viewing.
  await agent.locator('.activity-tabs button', { hasText: 'Viewings' }).click()
  const google = await agent.getByRole('link', { name: 'Google Calendar' }).first().getAttribute('href')
  check('viewing has a Google Calendar link', /^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE/.test(google) && google.includes('Emaar'))
  const [download] = await Promise.all([agent.waitForEvent('download'), agent.getByRole('button', { name: /\.ics/ }).first().click()])
  const icsPath = path.join(OUTPUT_DIR, 'viewing.ics')
  await download.saveAs(icsPath)
  const ics = fs.readFileSync(icsPath, 'utf8')
  check('viewing downloads as an .ics calendar file', ics.startsWith('BEGIN:VCALENDAR') && ics.includes('LOCATION:Emaar sales centre\\, Downtown'))
  fs.rmSync(icsPath, { force: true })

  // Offline: a call is kept on the device and sent when the connection is back.
  await agent.locator('.activity-tabs button', { hasText: 'Timeline' }).click()
  await actx.setOffline(true)
  await agent.getByPlaceholder(/What happened/).fill('E2E offline call')
  await agent.getByRole('button', { name: 'Add activity' }).click()
  await agent.getByText('1 change waiting to sync').waitFor({ timeout: 10000 }).catch(() => undefined)
  check('offline: the call waits on the device', (await agent.locator('.app-main').innerText()).includes('1 change waiting to sync'))
  check('offline: nothing reached the server yet', !(await one("SELECT id FROM activities WHERE notes = 'Answered — E2E offline call'")))
  await actx.setOffline(false)
  const synced = await poll("SELECT id, type FROM activities WHERE notes = 'Answered — E2E offline call'")
  check('back online: the call is saved', synced && synced.type === 'call')
  await agent.getByText('waiting to sync').waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined)
  check('back online: the waiting banner goes away', !(await agent.locator('.app-main').innerText()).includes('waiting to sync'))
  await actx.close()

  // ============================ MANAGER (desktop) ============================
  const mctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const manager = await mctx.newPage()
  watch(manager)
  manager.on('dialog', (dialog) => dialog.accept())
  await signIn(manager, 'managera')
  await manager.waitForSelector('.sidebar', { timeout: 30000 })
  await manager.locator('.sidebar nav button', { hasText: 'Deals' }).click()
  await manager.locator('button', { hasText: DEAL }).first().click()
  let detail = manager.getByRole('dialog', { name: DEAL })
  await detail.getByRole('button', { name: 'Edit deal' }).click()
  const edit = manager.getByRole('dialog', { name: 'Edit deal' })
  await edit.getByLabel('Commission (%)').fill('3')
  await edit.getByLabel('Agent share (%)').fill('40')
  await edit.getByLabel('Payment method').selectOption('cash')
  check('cash payment shows the goAML warning', (await edit.innerText()).includes('goAML Real Estate Activity Report may be required'))
  await edit.getByRole('button', { name: 'Save deal' }).click()
  const terms = await poll('SELECT * FROM deals WHERE id = ?', [deal.id], (r) => r && Number(r.commission_pct) === 3)
  check('manager sets commission terms', terms && Number(terms.commission_aed) === 72000 && Number(terms.agent_share_pct) === 40 && terms.payment_method === 'cash')
  // After saving, the deal opens again.
  detail = manager.getByRole('dialog', { name: DEAL })
  await detail.waitFor()
  check('deal flags the missing goAML report', (await detail.innerText()).includes('Real Estate Activity Report on goAML may be required'))
  await detail.getByRole('button', { name: 'Edit deal' }).click()
  await manager.getByRole('dialog', { name: 'Edit deal' }).getByLabel('goAML report reference').fill('REAR-2026-0042')
  await manager.getByRole('dialog', { name: 'Edit deal' }).getByRole('button', { name: 'Save deal' }).click()
  check('goAML reference recorded', (await poll('SELECT aml_report_ref FROM deals WHERE id = ?', [deal.id], (r) => r?.aml_report_ref))?.aml_report_ref === 'REAR-2026-0042')

  // Move through the stages to completion.
  detail = manager.getByRole('dialog', { name: DEAL })
  await detail.waitFor()
  for (const next of ['Contract signed', 'Transfer / handover', 'Completed']) {
    await detail.getByRole('button', { name: `Move to ${next}` }).click()
    await detail.locator('[aria-current="step"]', { hasText: next }).waitFor({ timeout: 10000 })
  }
  const completed = await poll('SELECT stage, closed_at FROM deals WHERE id = ?', [deal.id], (r) => r?.stage === 'completed')
  check('deal completed with a closing date', completed && completed.stage === 'completed' && completed.closed_at)
  check('the lead stays Won when the deal completes', (await poll('SELECT stage FROM leads WHERE id = ?', [lead.id], (r) => r?.stage === 'won'))?.stage === 'won')
  check('deal changes are in the audit log', Boolean(await one("SELECT id FROM audit_log WHERE action = 'deal.update' AND entity_id = ?", [deal.id])))
  await detail.getByRole('button', { name: 'Close' }).last().click()
  await manager.getByRole('combobox', { name: 'Deal stage' }).selectOption('completed')
  const statement = await manager.locator('section', { hasText: 'Commission by agent this year' }).innerText()
  check('commission statement shows the agent’s 40% share', statement.includes('Test agentA1') && statement.includes('AED 72,000') && statement.includes('AED 28,800'), statement)
  await manager.screenshot({ path: path.join(OUTPUT_DIR, 'deals.png'), fullPage: true })

  // Reports.
  await manager.locator('.sidebar nav button', { hasText: 'Reports' }).click()
  await manager.getByRole('radio', { name: 'All time' }).click()
  const reports = await manager.locator('.content').innerText()
  check('reports show earned commission and the Bayut source', reports.includes('Commission earned') && /72K AED/.test(reports) && reports.includes('Bayut'), reports.slice(0, 300))
  check('reports list agents with response times', reports.includes('Median response') && reports.includes('Test agentA1'))

  // Property photos.
  await manager.locator('.sidebar nav button', { hasText: 'Properties' }).click()
  await manager.getByRole('button', { name: '+ Add property' }).click()
  const pform = manager.getByRole('dialog', { name: 'Add property' })
  await pform.getByLabel('Title').fill(PROPERTY)
  await pform.getByLabel('Price (AED)').fill('1500000')
  await pform.getByLabel('Area / community').fill('JVC')
  await pform.getByLabel(/^Bedrooms/).fill('1')
  await pform.getByRole('button', { name: 'Save property' }).click()
  await manager.locator('button', { hasText: PROPERTY }).click()
  const pdetail = manager.getByRole('dialog', { name: PROPERTY })
  await pdetail.getByLabel('Add photos').setInputFiles(pngPath)
  const photo = await poll("SELECT pp.* FROM property_photos pp JOIN properties p ON p.id = pp.property_id WHERE p.title = ?", [PROPERTY])
  check('photo uploaded to private storage', photo && photo.mime_type === 'image/png' && photo.storage_key.startsWith('property-photos/'))
  await pdetail.locator(`img[src="/api/property-photos/${photo.id}"]`).waitFor({ timeout: 10000 })
  const shown = await pdetail.locator('img').first().evaluate((img) => img.decode().then(() => img.naturalWidth > 0, () => false))
  check('photo shows in the property', shown)
  await pdetail.getByRole('button', { name: 'Close' }).last().click()
  check('photo is the card cover', (await manager.locator('button', { hasText: PROPERTY }).locator('img').count()) === 1)
  const anonymous = await fetch(`${BASE}/api/property-photos/${photo.id}`)
  check('photos are not public', anonymous.status === 401)
  await mctx.close()

  // ============================ AGENT (mobile) ============================
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const m = await phone.newPage()
  watch(m)
  await signIn(m, 'agenta1')
  await m.waitForSelector('.m-bottom-nav', { timeout: 30000 })
  await m.locator('.m-bottom-nav button', { hasText: 'More' }).click()
  await m.locator('.m-more-group button', { hasText: 'Deals' }).click()
  await m.getByRole('combobox', { name: 'Deal stage' }).selectOption('')
  check('mobile Deals lists the agent’s deal', (await m.locator('.m-feature').innerText()).includes(DEAL))
  await m.getByRole('button', { name: 'Back' }).click()
  await m.locator('.m-more-group button', { hasText: 'Reports' }).click()
  const mreports = await m.locator('.m-feature').innerText()
  check('mobile Reports shows the funnel and speed to lead', mreports.includes('Funnel') && mreports.includes('Speed to lead'))
  await m.screenshot({ path: path.join(OUTPUT_DIR, 'mobile-reports.png'), fullPage: true })
  await m.getByRole('button', { name: 'Back' }).click()
  await m.locator('.m-bottom-nav button', { hasText: 'Leads' }).click()
  await m.getByPlaceholder(/Search name/).fill('Test Lead A1')
  await m.locator('.m-lead-card', { hasText: 'Test Lead A1' }).click()
  await m.getByText('KYC complete').waitFor({ timeout: 10000 })
  const overview = await m.locator('.m-detail-body').innerText()
  check('mobile lead shows its deal and KYC status', overview.includes(DEAL) && overview.includes('KYC complete'))
  await m.screenshot({ path: path.join(OUTPUT_DIR, 'mobile-lead-deal.png'), fullPage: true })
  await phone.close()

  check('no browser errors', errors.length === 0, errors.join(' | '))
  await browser.close()
  await db.end()
  fs.rmSync(pngPath, { force: true })
  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
})().catch((error) => {
  console.error(error)
  process.exit(1)
})
