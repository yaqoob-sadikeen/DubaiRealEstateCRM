// Phase 2 end-to-end test: property inventory and matching, viewings, WhatsApp
// templates, duplicate warnings, lead routing and the inbound-lead API, on desktop
// and mobile, checked against MySQL. Needs fixtures from live-fixtures.cjs (setup).
//   node --env-file=.env.local <this file>
const { BASE, OUTPUT_DIR, launchBrowser, assertLocalDatabase, connectDb, passTwoStep } = require('./lib.cjs')
assertLocalDatabase()
const path = require('path')

const DOMAIN = 'svish-test.example.com'
const PASSWORD = 'Test-Passw0rd-' + 'svish'
const PROPERTY = 'E2E Property Marina 2BR'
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
  const all = async (sql, args) => (await db.query(sql, args))[0]
  const poll = async (sql, args, ok = (row) => Boolean(row)) => {
    let row
    for (let i = 0; i < 40; i++) {
      row = await one(sql, args)
      if (ok(row)) return row
      await wait(250)
    }
    return row
  }

  // --- Extra fixtures: a lead with clear wishes, and the current templates -------------
  const teamA = (await one("SELECT id FROM teams WHERE name = 'Test Team A'")).id
  const lead = await one("SELECT id FROM leads WHERE name = 'Test Lead A1'")
  await db.query(
    "UPDATE leads SET budget = 2500000, bedrooms = '2 BR', area = 'Dubai Marina', phone = '+971 50 111 2233', phone_key = '501112233' WHERE id = ?",
    [lead.id],
  )
  const savedTemplates = await all('SELECT * FROM message_templates')
  const savedModes = await all('SELECT id, assignment_mode, last_assigned_user_id FROM teams')

  const browser = await launchBrowser()
  const errors = []
  const watch = (p) => p.on('pageerror', (e) => errors.push(e.message))

  try {
    // ============================ DESKTOP (admin) ============================
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    watch(page)
    page.on('dialog', (dialog) => dialog.accept())
    // Record WhatsApp links instead of opening wa.me.
    await page.addInitScript(() => {
      window.__opened = []
      window.open = (url) => {
        window.__opened.push(String(url))
        return null
      }
    })
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
    await page.locator('input[type=email]').fill(`admin@${DOMAIN}`)
    await page.locator('.password-wrap input').fill(PASSWORD)
    await page.getByRole('button', { name: /^Sign in/ }).click()
    await passTwoStep(page, `admin@${DOMAIN}`, '.sidebar')
    check('dashboard has a "Viewings this week" card', (await page.locator('.stat-grid').innerText()).includes('Viewings this week'))

    // --- Property inventory --------------------------------------------------------------
    await page.locator('.sidebar nav button', { hasText: 'Properties' }).click()
    await page.getByRole('button', { name: '+ Add property' }).click()
    const form = page.getByRole('dialog', { name: 'Add property' })
    await form.getByRole('button', { name: 'Save property' }).click()
    check('property form refuses a blank title', await form.getByRole('alert').waitFor({ timeout: 10000 }).then(() => true, () => false))
    await form.getByLabel('Title').fill(PROPERTY)
    await form.getByLabel('Price (AED)').fill('2400000')
    await form.getByLabel('Area / community').fill('Dubai Marina')
    await form.getByLabel(/^Bedrooms/).fill('2')
    await form.getByLabel('Developer').fill('Emaar')
    await form.getByLabel(/^Permit no\./).fill('7100123456')
    await form.getByRole('button', { name: 'Save property' }).click()
    const property = await poll('SELECT * FROM properties WHERE title = ?', [PROPERTY])
    check(
      'new property saved to MySQL',
      property && Number(property.price_aed) === 2400000 && property.bedrooms === 2 && property.area === 'Dubai Marina' && property.status === 'available',
      JSON.stringify(property),
    )
    const card = page.locator('button', { hasText: PROPERTY })
    await card.waitFor()
    check('property card shows its matching lead count', (await card.innerText()).includes('1 matching lead'), await card.innerText())
    await page.getByLabel('Search properties').fill('7100123456')
    check('search finds a property by permit number', (await page.locator('button', { hasText: PROPERTY }).count()) === 1)
    await page.getByLabel('Search properties').fill('no such property')
    check('search hides properties that do not match', (await page.locator('button', { hasText: PROPERTY }).count()) === 0)
    await page.getByLabel('Search properties').fill('')

    // Property detail → matching lead → open it.
    await card.click()
    const detail = page.getByRole('dialog', { name: PROPERTY })
    check('property detail lists the matching lead', (await detail.innerText()).includes('Test Lead A1'))
    await detail.locator('li', { hasText: 'Test Lead A1' }).getByRole('button', { name: 'Open' }).click()
    await page.waitForSelector('.detail-header')
    check('"Open" on a matching lead opens that lead', (await page.locator('.detail-name h1').innerText()).includes('Test Lead A1'))

    // --- Matching properties on the lead -------------------------------------------------
    const matching = page.locator('.info-card', { hasText: 'Matching properties' })
    check('lead shows the property under "Matching properties"', (await matching.innerText()).includes(PROPERTY))
    await matching.getByRole('button', { name: '+ Interested' }).first().click()
    const interested = await poll('SELECT * FROM lead_properties WHERE lead_id = ? AND property_id = ?', [lead.id, property.id])
    check('"+ Interested" links the inventory property to the lead', Boolean(interested))

    // --- WhatsApp composer -----------------------------------------------------------------
    await page.locator('.contact-btn--whatsapp').click()
    const composer = page.getByRole('dialog', { name: 'WhatsApp Test Lead A1' })
    await composer.waitFor()
    const firstMessage = await composer.getByLabel('Message').inputValue()
    check('template is filled with the client’s first name', firstMessage.includes('Test') && !/\{client\}/.test(firstMessage), firstMessage)
    await composer.getByLabel('Message').fill('E2E WhatsApp message to the client')
    await composer.getByRole('button', { name: 'Open WhatsApp' }).click()
    await composer.waitFor({ state: 'detached' })
    const opened = await page.evaluate(() => window.__opened)
    check('WhatsApp opens wa.me with the number and message', opened.some((u) => u.startsWith('https://wa.me/971501112233?text=') && u.includes('E2E%20WhatsApp')), opened.join(' '))
    const waLog = await poll("SELECT * FROM activities WHERE lead_id = ? AND type = 'whatsapp'", [lead.id])
    check('WhatsApp message logged on the timeline', waLog && waLog.notes.includes('E2E WhatsApp message'), JSON.stringify(waLog))

    // --- Viewings ----------------------------------------------------------------------------
    await page.locator('.activity-tabs button', { hasText: 'Viewings' }).click()
    await page.getByRole('button', { name: '+ Schedule viewing' }).click()
    await page.getByLabel('Property', { exact: true }).selectOption(property.id)
    await page.getByRole('button', { name: 'Schedule', exact: true }).click()
    const viewing = await poll('SELECT * FROM viewings WHERE lead_id = ?', [lead.id])
    check('viewing saved with the property, agent and team', viewing && viewing.property_id === property.id && viewing.team_id === teamA && viewing.status === 'scheduled', JSON.stringify(viewing))
    const staged = await poll('SELECT stage FROM leads WHERE id = ?', [lead.id], (r) => r && r.stage === 'viewing')
    check('scheduling a viewing moves a new lead to "Viewing"', staged && staged.stage === 'viewing', JSON.stringify(staged))
    const confirm = page.getByRole('dialog', { name: 'WhatsApp Test Lead A1' })
    await confirm.waitFor()
    check('after scheduling, a viewing confirmation is offered', (await confirm.getByLabel('Message').inputValue()).includes(PROPERTY))
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await page.getByRole('button', { name: 'Completed', exact: true }).click()
    await page.getByLabel('Viewing feedback').fill('Liked the layout, wants a higher floor')
    await page.getByRole('button', { name: 'Save result' }).click()
    const done = await poll('SELECT * FROM viewings WHERE id = ?', [viewing.id], (r) => r && r.status === 'completed')
    check('viewing result saved with feedback', done && done.status === 'completed' && done.outcome.includes('higher floor'), JSON.stringify(done))
    check('viewing result logged on the timeline', Boolean(await poll("SELECT id FROM activities WHERE lead_id = ? AND type = 'viewing'", [lead.id])))
    await page.locator('.back-btn').click()

    // --- Duplicate warning in the lead form -------------------------------------------------
    await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()
    await page.getByRole('button', { name: /Add lead/ }).first().click()
    await page.locator('#lead-name').fill('E2E Duplicate')
    await page.locator('.drawer').getByLabel('Assigned to').selectOption({ label: 'Test agentA1' }) // admins pick the owner
    await page.getByPlaceholder('Phone number').fill('050 111 2233')
    const warning = page.locator('.drawer [role=status]', { hasText: 'Possible duplicate' })
    await warning.waitFor({ timeout: 10000 })
    check('typing a known phone (other format) warns about the existing lead', (await warning.innerText()).includes('Test Lead A1'), await warning.innerText())
    await page.getByRole('button', { name: 'Add lead' }).last().click()
    await wait(800)
    check('first "Add lead" on a duplicate asks for confirmation', !(await one("SELECT id FROM leads WHERE name = 'E2E Duplicate'")) && (await page.locator('.drawer-footer [role=alert]').innerText()).includes('existing lead'))
    await page.getByRole('button', { name: 'Add lead' }).last().click()
    const duplicate = await poll("SELECT phone_key FROM leads WHERE name = 'E2E Duplicate'")
    check('second "Add lead" adds it anyway, with the same phone key', duplicate && duplicate.phone_key === '501112233', JSON.stringify(duplicate))

    // --- Admin: WhatsApp templates ----------------------------------------------------------
    await page.locator('.sidebar nav button', { hasText: 'Settings' }).click()
    await page.getByRole('radio', { name: 'WhatsApp templates', exact: true }).click()
    await page.getByLabel('Template name').first().fill('E2E Greeting')
    await page.getByLabel('Template message').first().fill('Hi {client}, this is {agent} from Svish Realty.')
    await page.getByRole('button', { name: 'Save templates' }).click()
    const template = await poll("SELECT * FROM message_templates WHERE name = 'E2E Greeting'")
    check('admin edits to WhatsApp templates are saved', template && template.body.includes('{agent}'), JSON.stringify(template))

    // --- Admin: routing and lead-capture keys ----------------------------------------------
    await page.getByRole('radio', { name: 'Lead capture', exact: true }).click()
    const teamRow = page.locator('div', { has: page.locator('strong', { hasText: /^Test Team A$/ }) }).last()
    await teamRow.getByRole('button', { name: 'Round-robin' }).click()
    const mode = await poll('SELECT assignment_mode FROM teams WHERE id = ?', [teamA], (r) => r && r.assignment_mode === 'round-robin')
    check('admin sets Team A to round-robin', mode && mode.assignment_mode === 'round-robin', JSON.stringify(mode))
    await page.getByPlaceholder('e.g. Bayut via Zapier').fill('E2E Key')
    await page.getByLabel('Lead source').selectOption('Bayut')
    await page.getByLabel(/^Team/).selectOption(teamA)
    await page.getByRole('button', { name: 'Create key' }).click()
    const keyText = (await page.locator('code', { hasText: /^svk_/ }).innerText({ timeout: 10000 })).trim()
    check('new key is shown once', /^svk_[A-Za-z0-9_-]{20,}$/.test(keyText))
    const stored = await poll("SELECT * FROM integration_keys WHERE name = 'E2E Key'")
    check(
      'only a hash of the key is stored',
      stored && stored.key_hash.length === 64 && !Object.values(stored).some((v) => String(v) === keyText) && keyText.startsWith(stored.key_prefix),
    )

    // --- Inbound lead API ---------------------------------------------------------------------
    const send = (body, key = keyText) =>
      fetch(`${BASE}/api/leads/inbound`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    const bad = await send({ name: 'E2E Inbound', phone: '+971 52 333 4444' }, 'svk_wrong')
    check('inbound API refuses an unknown key', bad.status === 401)
    const invalid = await send({ name: 'E2E Inbound' })
    check('inbound API refuses a lead without a phone', invalid.status === 422, String(invalid.status))
    const created = await send({ name: 'E2E Inbound', mobile: '+971 52 333 4444', email: 'e2e-inbound@example.com', budget: '2.5M', area: 'JLT', message: 'Interested in 2BR', listing_reference: 'BY-777' })
    const createdBody = await created.json()
    check('inbound API creates a new lead (201)', created.status === 201 && createdBody.ok && !createdBody.duplicate, JSON.stringify(createdBody))
    const inbound = await one(
      "SELECT l.*, u.name AS agent, u.team_id AS agent_team FROM leads l LEFT JOIN users u ON u.id = l.assigned_agent_id WHERE l.name = 'E2E Inbound'",
    )
    check(
      'inbound lead has the key’s source and team, budget and area',
      inbound && inbound.source === 'Bayut' && inbound.team_id === teamA && Number(inbound.budget) === 2500000 && inbound.area === 'JLT',
      JSON.stringify(inbound && { s: inbound.source, b: inbound.budget, a: inbound.area }),
    )
    check('round-robin gives the inbound lead to an active Team A agent', inbound && inbound.agent_team === teamA && /Test agentA[12]/.test(inbound.agent), inbound && inbound.agent)
    check('inbound lead gets a follow-up within the hour', inbound && inbound.next_follow_up && new Date(inbound.next_follow_up) - Date.now() < 3600_000)
    const repeat = await send({ name: 'E2E Inbound again', phone: '0523334444', message: 'Still looking' })
    const repeatBody = await repeat.json()
    check('repeat enquiry (other phone format) is merged, not duplicated', repeat.status === 200 && repeatBody.duplicate === true && (await all("SELECT id FROM leads WHERE phone_key = '523334444'")).length === 1, JSON.stringify(repeatBody))
    const repeatNote = await one("SELECT notes, author_id FROM activities WHERE lead_id = ? AND notes LIKE '%Still looking%'", [inbound.id])
    check('repeat enquiry is noted on the existing lead', repeatNote && repeatNote.author_id === null, JSON.stringify(repeatNote))
    const second = await send({ name: 'E2E Inbound Two', phone: '+971 52 333 5555' })
    const secondLead = await one("SELECT assigned_agent_id FROM leads WHERE name = 'E2E Inbound Two'")
    check('round-robin gives the next lead to the other agent', second.status === 201 && secondLead && secondLead.assigned_agent_id !== inbound.assigned_agent_id)
    const used = await one("SELECT last_used_at FROM integration_keys WHERE name = 'E2E Key'")
    check('key records when it was last used', Boolean(used && used.last_used_at))
    const audited = await all("SELECT actor_name, action FROM audit_log WHERE entity_id = ?", [inbound.id])
    check('inbound leads are written to the audit log under the key’s name', audited.some((a) => a.action === 'lead.inbound' && a.actor_name === 'E2E Key'), JSON.stringify(audited))

    // Revoke → refused.
    await page.locator('li', { hasText: 'E2E Key' }).getByRole('button', { name: 'Revoke' }).click()
    await poll("SELECT active FROM integration_keys WHERE name = 'E2E Key'", [], (r) => r && !r.active)
    const revoked = await send({ name: 'E2E After Revoke', phone: '+971 52 333 6666' })
    check('a revoked key is refused', revoked.status === 401 && !(await one("SELECT id FROM leads WHERE name = 'E2E After Revoke'")))
    await page.screenshot({ path: path.join(OUTPUT_DIR, 'lead-capture.png'), fullPage: true })

    // ============================ MOBILE (agent A1) ============================
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    const m = await mctx.newPage()
    watch(m)
    await m.goto(BASE, { waitUntil: 'networkidle' })
    await m.locator('input[type=email]').fill(`agenta1@${DOMAIN}`)
    await m.locator('.password-wrap input').fill(PASSWORD)
    await m.getByRole('button', { name: /^Sign in/ }).click()
    await m.waitForSelector('.m-bottom-nav', { timeout: 30000 })
    await m.locator('.m-bottom-nav button', { hasText: 'More' }).click()
    const more = await m.locator('.m-main').innerText()
    check('agent’s More menu has Properties but no admin tools', more.includes('Properties') && !/WhatsApp templates|Lead capture|Audit log/.test(more))
    await m.locator('.m-more-group button', { hasText: 'Properties' }).click()
    const mobileCard = m.locator('button', { hasText: PROPERTY })
    await mobileCard.waitFor()
    await mobileCard.click()
    const sheet = m.getByRole('dialog', { name: PROPERTY })
    check('agent sees the property, without an edit button', (await sheet.innerText()).includes('Emaar') && (await sheet.getByRole('button', { name: 'Edit property' }).count()) === 0)
    await m.screenshot({ path: path.join(OUTPUT_DIR, 'mobile-property.png') })
    await sheet.getByRole('button', { name: 'Close' }).last().click()
    await m.getByRole('button', { name: 'Back' }).click()
    await m.locator('.m-bottom-nav button', { hasText: 'Leads' }).click()
    await m.getByPlaceholder(/Search name/).fill('Test Lead A1')
    await m.locator('.m-lead-card', { hasText: 'Test Lead A1' }).click()
    await m.getByRole('tab', { name: 'Viewings' }).click()
    const mv = await m.locator('.m-detail-body').innerText()
    check('mobile lead shows the completed viewing and feedback', mv.includes('Completed') && mv.includes('higher floor'), mv.slice(0, 300))
    await m.screenshot({ path: path.join(OUTPUT_DIR, 'mobile-viewings.png') })
    // Agent A1 cannot see the leads of agent A2: a duplicate warning must not reveal the name.
    await m.getByRole('button', { name: 'Back' }).click()
    await m.getByRole('button', { name: 'Quick actions' }).click()
    await m.locator('.m-quick-list button', { hasText: 'Add lead' }).click()
    await m.getByPlaceholder('Client name').fill('E2E Mobile Duplicate')
    const otherLead = (await all("SELECT name, phone FROM leads WHERE name = 'E2E Inbound Two'"))[0]
    const secondAgent = (await one("SELECT u.email FROM leads l JOIN users u ON u.id = l.assigned_agent_id WHERE l.name = 'E2E Inbound Two'")).email
    await m.getByPlaceholder('Phone number').fill('52 333 5555')
    const mwarn = m.locator('.m-sheet [role=status]', { hasText: 'Possible duplicate' })
    await mwarn.waitFor({ timeout: 10000 })
    const mwarnText = await mwarn.innerText()
    if (secondAgent === `agenta1@${DOMAIN}`) {
      check('mobile duplicate warning names the agent’s own lead', mwarnText.includes(otherLead.name), mwarnText)
    } else {
      check('mobile duplicate warning hides a lead the agent cannot see', !mwarnText.includes(otherLead.name) && mwarnText.includes('someone else'), mwarnText)
    }
    await mctx.close()
  } finally {
    // Put shared settings back the way they were.
    await db.query('DELETE FROM message_templates')
    for (const row of savedTemplates) await db.query('INSERT INTO message_templates SET ?', [row])
    for (const row of savedModes) {
      await db.query('UPDATE teams SET assignment_mode = ?, last_assigned_user_id = ? WHERE id = ?', [row.assignment_mode, row.last_assigned_user_id, row.id])
    }
  }

  check('no browser errors', errors.length === 0, errors.join(' | '))
  await browser.close()
  await db.end()
  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
})().catch((error) => {
  console.error(error)
  process.exit(1)
})
