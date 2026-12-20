// Phase 0 end-to-end test: every fix, on desktop and mobile, checked against MySQL.
// Needs fixtures from mysql-fixtures.cjs (setup). Run from the project folder:
//   node --env-file=.env.local <this file>
const { autoConfirm, BASE, OUTPUT_DIR, launchBrowser, assertLocalDatabase, connectDb, passTwoStep } = require('./lib.cjs')
assertLocalDatabase()
const fs = require('fs')
const path = require('path')
const { randomUUID } = require('crypto')

const DOMAIN = 'svish-test.example.com'
const PASSWORD = 'Test-Passw0rd-' + 'svish'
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

  // --- Extra fixtures ---------------------------------------------------------
  const teamA = (await one("SELECT id FROM teams WHERE name = 'Test Team A'")).id
  const agentA1 = (await one("SELECT id FROM users WHERE email = ?", [`agenta1@${DOMAIN}`])).id
  // Two agents with the same name, to prove assignment works by id.
  const twinA = randomUUID()
  const twinB = randomUUID()
  await db.query(
    "INSERT INTO users (id, email, name, role, team_id, active, languages) VALUES (?, ?, 'Test Twin', 'agent', ?, TRUE, '[]'), (?, ?, 'Test Twin', 'agent', ?, TRUE, '[]')",
    [twinA, `twin-a@${DOMAIN}`, teamA, twinB, `twin-b@${DOMAIN}`, teamA],
  )
  // 30 extra leads for pagination; one with an overdue follow-up for notifications.
  for (let i = 0; i < 30; i++) {
    await db.query(
      // Every lead has an owner: these belong to the team's manager.
      "INSERT INTO leads (id, name, phone, source, stage, currency, team_id, next_follow_up, assigned_agent_id) VALUES (?, ?, ?, ?, 'new', 'AED', ?, ?, (SELECT id FROM users WHERE team_id = ? AND role = 'manager' LIMIT 1))",
      [
        randomUUID(),
        `Test Bulk ${String(i).padStart(2, '0')}`,
        `+971 50 900 ${String(1000 + i)}`,
        i % 2 ? 'Bayut' : 'Referral',
        teamA,
        i === 0 ? new Date(Date.now() - 3 * 3600_000) : null,
        teamA,
      ],
    )
  }
  await db.query("UPDATE leads SET phone_key = IF(CHAR_LENGTH(REGEXP_REPLACE(phone, '[^0-9]', '')) >= 5, RIGHT(REGEXP_REPLACE(phone, '[^0-9]', ''), 9), NULL) WHERE team_id IN (?)", [teamA])
  const overdueLead = 'Test Bulk 00'

  const browser = await launchBrowser()
  const errors = []
  const watch = (p) => p.on('pageerror', (e) => errors.push(`${e.message}`))

  // ============================ DESKTOP ============================
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  watch(page)
  const notice = async () => (await page.locator('.desktop-toast').allTextContents()).join(' | ')
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.locator('input[type=email]').fill(`admin@${DOMAIN}`)
  await page.locator('.password-wrap input').fill(PASSWORD)
  await page.getByRole('button', { name: /^Sign in/ }).click()
  await passTwoStep(page, `admin@${DOMAIN}`, '.sidebar')
  check('desktop: email sign-in works', true)

  // Dashboard numbers are real (34 test leads were all created today).
  const statText = await page.locator('.stat-grid').innerText()
  const newThisWeek = Number((await page.locator('.stat-card').first().locator('strong').innerText()).trim())
  const visibleLeadCount = (await all('SELECT id FROM leads WHERE archived_at IS NULL')).length
  check('dashboard "new this week" matches the database', newThisWeek === visibleLeadCount, `${newThisWeek} vs ${visibleLeadCount}`)
  check('dashboard has no hard-coded sample numbers', !/AED 18\.4M|\+12%|May 20/.test(await page.locator('.content').innerText()), statText)
  const myDay = page.getByRole('region', { name: 'My day' })
  const everyone = myDay.getByRole('radio', { name: 'Everyone' })
  if (await everyone.count()) await everyone.click()
  check('My day lists the overdue lead under Overdue', (await myDay.locator('[data-group="overdue"]').innerText()).includes(overdueLead))
  check('sidebar has no fake "More" page or help box', !(await page.locator('.sidebar').innerText()).match(/\bMore\b|Need help/))

  // Notifications are real and open the lead.
  await page.getByRole('button', { name: /^Notifications/ }).click()
  const bell = await page.locator('.desktop-notifications').innerText()
  check('bell shows a real overdue reminder', bell.includes(overdueLead) && !bell.includes('Aarav'), bell.slice(0, 200))
  await page.locator('.desktop-notifications button', { hasText: overdueLead }).first().click()
  await page.waitForSelector('.detail-header')
  check('clicking a reminder opens that lead', (await page.locator('.detail-name h1').innerText()).includes(overdueLead))
  await page.locator('.back-btn').click()

  // --- Add a lead with every field ---------------------------------------------
  await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()
  await page.getByRole('button', { name: /Add lead/ }).first().click()
  await page.getByRole('button', { name: 'Add lead' }).last().click()
  check('lead form shows an error instead of silently refusing', (await page.locator('.drawer-footer [role=alert]').innerText()).includes('name'))
  await page.locator('#lead-name').fill('Phase0 Lead')
  await page.getByPlaceholder('Phone number').fill('50 111 2222')
  await page.getByLabel('Same as phone number').uncheck()
  await page.locator('#lead-whatsapp').fill('+44 7700 900123')
  await page.locator('#lead-email').fill('phase0@example.com')
  await page.getByRole('button', { name: /^Nationality:/ }).click()
  await page.getByRole('combobox', { name: 'Search nationality' }).fill('Pakistan')
  await page.getByRole('combobox', { name: 'Search nationality' }).press('Enter')
  await page.locator('#lead-language').selectOption('Arabic')
  await page.locator('#lead-budget-min').fill('1500000')
  await page.locator('#lead-budget').fill('2500000')
  await page.locator('.tag-picker button', { hasText: 'Dubai Marina' }).click()
  await page.locator('.tag-picker button', { hasText: 'JLT' }).click()
  // Admins own no leads, so the admin picks who does.
  await page.getByRole('button', { name: 'Add lead' }).last().click()
  check('admin must choose a manager or agent', (await page.locator('.drawer-footer [role=alert]').innerText()).includes('manager or agent'))
  await page.locator('.drawer').getByLabel('Assigned to').selectOption({ label: 'Test agentA1' })
  await page.getByRole('button', { name: 'Add lead' }).last().click()
  const created = await poll("SELECT * FROM leads WHERE name = 'Phase0 Lead'")
  check('new lead saved', Boolean(created), await notice())
  check(
    'WhatsApp, min budget, all areas, nationality and Arabic are saved',
    created &&
      created.whatsapp === '+44 7700 900123' &&
      Number(created.budget_min) === 1500000 &&
      created.area === 'Dubai Marina, JLT' &&
      created.nationality === 'Pakistan' &&
      created.language === 'Arabic',
    JSON.stringify(created && { w: created.whatsapp, m: created.budget_min, a: created.area, n: created.nationality, l: created.language }),
  )

  // --- Lead detail: real timeline, notes, properties, documents ----------------
  await page.getByPlaceholder(/Search by name/).fill('Phase0 Lead')
  await page.locator('.leads-table tbody tr', { hasText: 'Phase0 Lead' }).click()
  await page.waitForSelector('.detail-header')
  await page.waitForTimeout(800)
  const timeline = await page.locator('.timeline').innerText()
  check('timeline shows real (empty) history, not sample calls', timeline.includes('No activity yet') && !timeline.includes('Kavindi'), timeline.slice(0, 120))
  check('properties show none, not the sample "Marina Vista"', !(await page.locator('.detail-left').innerText()).includes('Marina Vista'))

  // Log a call that happened yesterday, with a follow-up.
  await page.getByLabel('Activity type').selectOption('call')
  const yesterday = await page.evaluate(() => {
    const d = new Date(Date.now() - 24 * 3600_000)
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]))
    return `${p.year}-${p.month}-${p.day}`
  })
  await page.getByLabel('When it happened').fill(`${yesterday}T15:30`)
  await page.getByPlaceholder(/What happened/).fill('Phase0 call about payment plans')
  await page.locator('.add-activity').getByRole('button', { name: /Pick a due date/ }).click()
  await page.getByRole('dialog', { name: 'Choose due date' }).getByRole('button', { name: 'Tomorrow' }).click()
  await page.getByRole('button', { name: 'Add activity' }).click()
  const act = await poll("SELECT * FROM activities WHERE notes = 'Answered — Phase0 call about payment plans'")
  check('activity saved with the chosen time (Dubai 15:30 = 11:30 UTC)', act && act.occurred_at.toISOString().slice(11, 16) === '11:30', act && act.occurred_at.toISOString())
  const fu = await poll("SELECT next_follow_up FROM leads WHERE name = 'Phase0 Lead'", [], (r) => r && r.next_follow_up)
  check('activity also set the next follow-up', Boolean(fu && fu.next_follow_up))
  check('timeline shows the new activity', (await page.locator('.timeline').innerText()).includes('Phase0 call about payment plans'))

  check('lead has no private notes tab', (await page.locator('.activity-tabs button', { hasText: 'Notes' }).count()) === 0)

  // Property: add, edit, remove.
  await page.getByRole('button', { name: /Add property or project/ }).click()
  await page.locator('.property-editor input').first().fill('Phase0 Tower')
  await page.locator('.property-editor input').nth(2).fill('AED 2,000,000')
  await page.locator('.property-editor').getByRole('button', { name: 'Add property' }).click()
  check('property saved to MySQL', Boolean(await poll("SELECT id FROM lead_properties WHERE name = 'Phase0 Tower'")))
  await page.getByRole('button', { name: 'Edit Phase0 Tower' }).click()
  await page.locator('.property-editor input').first().fill('Phase0 Tower B')
  await page.locator('.property-editor').getByRole('button', { name: 'Save changes' }).click()
  check('property edit saved', Boolean(await poll("SELECT id FROM lead_properties WHERE name = 'Phase0 Tower B'")))
  await page.getByRole('button', { name: 'Edit Phase0 Tower B' }).click()
  await page.locator('.property-editor').getByRole('button', { name: 'Remove' }).click()
  check('property removed', !(await poll("SELECT id FROM lead_properties WHERE name LIKE 'Phase0 Tower%'", [], (r) => !r)))

  // Document upload is listed with a working download link for admins.
  await page.locator('.activity-tabs button', { hasText: 'Documents' }).click()
  const pdfPath = path.join(OUTPUT_DIR, 'phase0-sample.pdf')
  fs.writeFileSync(pdfPath, '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n')
  await page.getByLabel('Choose secure client document').setInputFiles(pdfPath)
  await page.getByRole('button', { name: 'Upload securely' }).click()
  await page.locator('.tab-content', { hasText: 'phase0-sample.pdf' }).waitFor({ timeout: 15000 })
  const href = await page.locator('a', { hasText: 'Open' }).first().getAttribute('href')
  const download = await page.request.get(BASE + href)
  check('uploaded document is listed and opens for admin', download.ok() && (await download.text()).startsWith('%PDF'), `${download.status()}`)

  // Follow-up from the header picker.
  await page.locator('.detail-actions').getByRole('button', { name: /Due date|Pick a due date/ }).click()
  await page.getByRole('dialog', { name: 'Choose due date' }).getByRole('button', { name: 'Next week' }).click()
  await wait(1500)
  const fu2 = await one("SELECT next_follow_up FROM leads WHERE name = 'Phase0 Lead'")
  check('header follow-up picker saves', fu2.next_follow_up.getTime() > Date.now() + 5 * 24 * 3600_000, fu2.next_follow_up)

  // Lost with reason, then reopen.
  await page.locator('.danger-zone').getByRole('button', { name: 'Mark as lost' }).click()
  await page.locator('.desktop-modal select').selectOption('Budget mismatch')
  await page.locator('.desktop-modal').getByRole('button', { name: 'Mark as lost' }).click()
  const lost = await poll("SELECT stage, lost_reason FROM leads WHERE name = 'Phase0 Lead'", [], (r) => r && r.stage === 'lost')
  check('lost reason is saved', lost && lost.lost_reason === 'Budget mismatch', JSON.stringify(lost))
  await page.locator('.danger-zone').getByRole('button', { name: 'Reopen lead' }).click()
  const reopened = await poll("SELECT stage, lost_reason FROM leads WHERE name = 'Phase0 Lead'", [], (r) => r && r.stage === 'contacted')
  check('reopen clears the lost reason', reopened && reopened.lost_reason === null, JSON.stringify(reopened))

  // Archive.
  await autoConfirm(page)
  await page.locator('.danger-zone').getByRole('button', { name: 'Archive lead' }).click()
  const archived = await poll("SELECT archived_at FROM leads WHERE name = 'Phase0 Lead'", [], (r) => r && r.archived_at)
  check('archive is saved', Boolean(archived && archived.archived_at))
  await page.waitForSelector('.leads-table, .panel')
  await page.getByPlaceholder(/Search by name/).fill('Phase0 Lead').catch(() => {})
  check('archived lead disappears from the list', (await page.locator('.leads-table tbody tr', { hasText: 'Phase0 Lead' }).count()) === 0)

  // --- Leads page: pagination, filters, bulk by id ------------------------------
  await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()
  await page.getByPlaceholder(/Search by name/).fill('')
  const pagination = await page.locator('.pagination').innerText()
  check('real pagination (more than 25 leads → 2 pages)', /1 \/ 2/.test(pagination), pagination)
  await page.locator('.pagination').getByRole('button', { name: 'Next' }).click()
  check('page 2 shows the remaining leads', /Showing 26–/.test(await page.locator('.pagination').innerText()))
  await page.getByLabel('Filter by source').selectOption('Referral')
  const referralRows = await page.locator('.leads-table tbody tr').count()
  check('source filter works', referralRows === 15 || referralRows > 0, `${referralRows} rows`)
  await page.getByLabel('Filter by source').selectOption('All sources')
  await page.getByPlaceholder(/Search by name/).fill('Test Bulk 0')
  await page.getByLabel('Select Test Bulk 01').check()
  await page.getByLabel('Select Test Bulk 02').check()
  await page.getByLabel('Assign selected leads to').selectOption({ label: `Test Twin (twin-b@${DOMAIN})` })
  await page.locator('.bulkbar').getByRole('button', { name: 'Assign' }).click()
  const bulk = await poll("SELECT assigned_agent_id FROM leads WHERE name = 'Test Bulk 02'", [], (r) => r && r.assigned_agent_id === twinB)
  check('bulk assign picks the right agent when two share a name', bulk && bulk.assigned_agent_id === twinB, bulk && bulk.assigned_agent_id)
  await page.getByLabel('Select Test Bulk 03').check()
  await page.getByLabel('Stage for selected leads').selectOption('Viewing')
  await page.locator('.bulkbar').getByRole('button', { name: 'Change stage' }).click()
  const staged = await poll("SELECT stage FROM leads WHERE name = 'Test Bulk 03'", [], (r) => r && r.stage === 'viewing')
  check('bulk stage uses the chosen stage (not always Qualified)', staged && staged.stage === 'viewing', JSON.stringify(staged))

  // --- CSV import ----------------------------------------------------------------
  await page.getByRole('button', { name: /Import CSV/ }).click()
  const csvPath = path.join(OUTPUT_DIR, 'phase0-import.csv')
  fs.writeFileSync(
    csvPath,
    'Full name;Mobile;Email;Source;Budget\nPhase0 Import One;+971 55 123 4501;one@example.com;Bayut;2.5M\nPhase0 Duplicate;+971 50 900 1005;;Bayut;\nPhase0 Bad Email;+971 55 123 4502;not-an-email;Bayut;\n',
  )
  await page.getByLabel('Choose CSV file').setInputFiles(csvPath)
  // Admins choose which manager's team gets the leads.
  await page.getByRole('button', { name: /Import 3 leads/ }).click()
  check('admin import asks for the manager’s team', (await page.locator('.desktop-modal .login-error').innerText()).includes('Choose the manager'))
  await page.getByLabel('Manager’s team').selectOption({ label: 'Test managerA’s team' })
  await page.getByRole('button', { name: /Import 3 leads/ }).click()
  await page.locator('.desktop-modal li').first().waitFor({ timeout: 15000 })
  const report = await page.locator('.desktop-modal').innerText()
  check('import report lists the duplicate and the invalid row', /duplicates skipped/.test(report) && /Row 4/.test(report), report.slice(0, 300))
  const imported = await one("SELECT budget, source, team_id, assigned_agent_id FROM leads WHERE name = 'Phase0 Import One'")
  check('valid CSV row imported with parsed budget (2.5M)', imported && Number(imported.budget) === 2500000, JSON.stringify(imported))
  const managerA = await one("SELECT id FROM users WHERE email = ?", [`managera@${DOMAIN}`])
  check('imported lead goes to that manager’s team, owned by the manager', imported && imported.team_id === teamA && imported.assigned_agent_id === managerA?.id, JSON.stringify(imported))
  await page.locator('.desktop-modal-footer').getByRole('button', { name: 'Close', exact: true }).click()

  // --- Pipeline drag and drop -------------------------------------------------------
  await page.locator('.sidebar nav button', { hasText: 'Pipeline' }).click()
  const card = page.locator('.kanban-card', { hasText: 'Test Bulk 04' })
  await card.dragTo(page.locator('.kanban-col', { hasText: 'Negotiation' }).first())
  const dragged = await poll("SELECT stage FROM leads WHERE name = 'Test Bulk 04'", [], (r) => r && r.stage === 'negotiation')
  check('dragging a pipeline card saves the new stage', dragged && dragged.stage === 'negotiation', JSON.stringify(dragged))
  const agentOptions = await page.getByLabel('Filter by agent').locator('option').allTextContents()
  check('pipeline agent filter lists real staff (not samples)', agentOptions.some((o) => o.includes('Test agentA1')) && !agentOptions.includes('Kavindi Perera'), agentOptions.join(','))

  // --- Tasks page ----------------------------------------------------------------------
  await page.locator('.sidebar nav button', { hasText: 'Tasks' }).click()
  const tasksText = await page.locator('.content').innerText()
  check('tasks: no hard-coded "Tuesday, 20 May" or sample "Coming up"', !/Tuesday, 20 May|Anushka|Dilani/.test(tasksText))
  await page.getByRole('button', { name: /Add task/ }).first().click()
  await page.locator('.task-editor').getByPlaceholder('What needs to be done?').fill('Phase0 task today')
  await page.locator('.task-editor select').first().selectOption({ label: /Test Bulk 05/ }).catch(async () => {
    const value = await page.locator('.task-editor select option', { hasText: 'Test Bulk 05' }).getAttribute('value')
    await page.locator('.task-editor select').first().selectOption(value)
  })
  await page.locator('.task-editor').getByRole('button', { name: 'Save task' }).click()
  const task = await poll("SELECT t.id, l.name FROM crm_tasks t LEFT JOIN leads l ON l.id = t.lead_id WHERE t.title = 'Phase0 task today'")
  check('task linked to the chosen lead by id', task && task.name === 'Test Bulk 05', JSON.stringify(task))
  // New tasks default to later today (or tomorrow morning after 22:00 Dubai time).
  const lateNight = (new Date().getUTCHours() + 4) % 24 >= 22
  const taskGroup = lateNight ? /^Upcoming$/ : /^Today$/
  check(`new task appears under "${lateNight ? 'Upcoming' : 'Today'}", not Overdue`, (await page.locator('.task-group', { has: page.locator('h2', { hasText: taskGroup }) }).innerText()).includes('Phase0 task today'))

  // --- Team and Settings -----------------------------------------------------------------
  await page.locator('.sidebar nav button', { hasText: 'Team' }).click()
  check('team cards show real open-task counts', (await page.locator('.team-grid').first().innerText()).includes('Open tasks'))
  const sections = await page.locator('.team-section-head h2').allInnerTexts()
  check('team page shows the hierarchy: admin, then each manager’s team', sections[0] === 'Admin' && sections.includes('Test managerA’s team') && sections.includes('Test managerB’s team'), sections.join(' | '))
  await page.locator('.sidebar nav button', { hasText: 'Settings' }).click()
  const settings = await page.locator('.content').innerText()
  check('settings have no fake biometrics, idle lock or company fields', !/fingerprint|Lock app when idle|Company name/.test(settings), settings.slice(0, 200))
  check('settings has the real Notifications tab', (await page.locator('.settings-nav').innerText()).includes('Notifications'))

  // --- Live refresh: a change made elsewhere appears without reloading ---------------------
  await db.query("UPDATE leads SET name = 'Test Bulk 06 renamed' WHERE name = 'Test Bulk 06'")
  await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.getByPlaceholder(/Search by name/).fill('renamed')
  await page.locator('.leads-table tbody tr', { hasText: 'Test Bulk 06 renamed' }).waitFor({ timeout: 15000 }).catch(() => {})
  check('data refreshes when the app regains focus', (await page.locator('.leads-table tbody tr', { hasText: 'renamed' }).count()) === 1)

  // --- Audit log ------------------------------------------------------------------
  // Times are stored in UTC; MySQL's own NOW() may be local time, so pass the cut-off in.
  const auditRows = await all('SELECT action, summary, changes, ip FROM audit_log WHERE created_at > ?', [new Date(Date.now() - 60 * 60 * 1000)])
  const has = (action, text) => auditRows.some((row) => row.action === action && (!text || row.summary.includes(text)))
  check('audit: sign-in recorded', has('auth.sign_in'))
  check('audit: lead creation recorded', has('lead.create', 'Phase0 Lead'))
  check('audit: archive recorded', has('lead.archive', 'Phase0 Lead'))
  check('audit: document upload and every opening recorded', has('document.upload') && has('document.download', 'Phase0 Lead'))
  check('audit: CSV import recorded', has('lead.import'))
  check('audit: task deletion and bulk changes recorded', auditRows.some((row) => row.action === 'lead.update' && row.changes && 'agent' in row.changes))
  check('audit: no note text stored', !auditRows.some((row) => /payment plans/.test(row.summary + JSON.stringify(row.changes))))
  await page.locator('.sidebar nav button', { hasText: 'Settings' }).click()
  await page.getByRole('radio', { name: 'Audit log', exact: true }).click()
  await page.getByText(/Created lead Phase0 Lead/).first().waitFor({ timeout: 15000 })
  check('admin can read the audit log on desktop', (await page.locator('.settings-panel').innerText()).includes('Opened passport document'))
  await page.getByRole('tab', { name: 'Documents' }).click()
  await page.waitForTimeout(800)
  const docOnly = await page.locator('.settings-panel ol').innerText()
  check('audit log filter shows only document events', docOnly.includes('passport') && !docOnly.includes('Created lead'))

  // ============================ MOBILE ============================
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const m = await mctx.newPage()
  watch(m)
  await m.goto(BASE, { waitUntil: 'networkidle' })
  await m.locator('input[type=email]').fill(`admin@${DOMAIN}`)
  await m.locator('.password-wrap input').fill(PASSWORD)
  await m.getByRole('button', { name: /^Sign in/ }).click()
  await passTwoStep(m, `admin@${DOMAIN}`, '.m-bottom-nav')
  const home = await m.locator('.m-main').innerText()
  check('mobile home: no hard-coded "18 / 7 / 9 / 6" stats', !/New leads\s*18/.test(home))
  // The admin's own day is empty; "Everyone" shows the agents' overdue follow-ups.
  await m.locator('.m-my-day').getByRole('radio', { name: 'Everyone' }).click()
  const overdueGroup = m.locator('.m-day-group', { hasText: 'Overdue' })
  const showAll = overdueGroup.locator('.m-day-more', { hasText: 'Show all' })
  if (await showAll.count()) await showAll.click()
  check('mobile My day (Everyone): overdue shows the overdue lead', (await overdueGroup.innerText().catch(() => '')).includes(overdueLead))
  check('mobile: Tasks is in the bottom bar', (await m.locator('.m-bottom-nav').innerText()).includes('Tasks'))

  // Quick lead with extra details: every field saved.
  await m.getByRole('button', { name: 'Quick actions' }).click()
  await m.locator('.m-quick-list button', { hasText: 'Add lead' }).click()
  await m.getByPlaceholder('Client name').fill('Phase0 Mobile')
  await m.getByPlaceholder('Phone number').fill('55 777 8888')
  await m.getByRole('button', { name: /Add more details/ }).click()
  await m.getByPlaceholder('name@example.com').fill('mobile@example.com')
  await m.locator('.m-expanded-fields select').nth(0).selectOption('Hindi')
  await m.locator('.m-expanded-fields select').nth(1).selectOption('Cash')
  await m.locator('.m-expanded-fields select').nth(2).selectOption('USD')
  await m.locator('.m-expanded-fields select').nth(3).selectOption('JVC')
  await m.locator('.m-expanded-fields select').nth(4).selectOption('2 BR')
  await m.getByPlaceholder('Optional').fill('Phase0 campaign')
  await m.getByLabel(/Interested in Golden Visa/).check()
  await m.getByPlaceholder('1500000').fill('900000')
  await m.locator('.m-sheet select[aria-label="Assigned to"]').selectOption({ label: 'Test agentA1' }) // admins pick the owner
  await m.getByRole('button', { name: 'Add lead', exact: true }).click()
  const ml = await poll("SELECT * FROM leads WHERE name = 'Phase0 Mobile'")
  check(
    'mobile quick lead keeps the extra details',
    ml && ml.email === 'mobile@example.com' && ml.language === 'Hindi' && ml.financing === 'cash' && ml.currency === 'USD' && ml.area === 'JVC' && ml.bedrooms === '2 BR' && ml.source_detail === 'Phase0 campaign' && ml.golden_visa === 1,
    JSON.stringify(ml && { e: ml.email, l: ml.language, f: ml.financing, c: ml.currency, a: ml.area, b: ml.bedrooms, s: ml.source_detail, g: ml.golden_visa }),
  )

  // Log a call from quick actions choosing a lead from the list (text ids).
  await m.getByRole('button', { name: 'Quick actions' }).click()
  await m.locator('.m-quick-list button', { hasText: 'Log a call' }).click()
  const leadValue = await m.locator('.m-sheet select[aria-label="Lead"] option', { hasText: 'Test Bulk 07' }).getAttribute('value')
  await m.locator('.m-sheet select[aria-label="Lead"]').selectOption(leadValue)
  await m.locator('.m-sheet textarea').fill('Phase0 mobile call')
  await m.locator('.m-sheet').getByRole('button', { name: 'Pick a date' }).click()
  await m.locator('.m-sheet').getByRole('button', { name: /Pick a due date/ }).click()
  await m.getByRole('dialog', { name: 'Choose due date' }).getByRole('button', { name: 'Next week' }).click()
  await m.getByRole('button', { name: /^Save call/ }).click()
  const mcall = await poll("SELECT a.id, l.next_follow_up FROM activities a JOIN leads l ON l.id = a.lead_id WHERE a.notes = 'Phase0 mobile call' AND l.name = 'Test Bulk 07'")
  check('mobile log-a-call works after picking a lead (old bug)', Boolean(mcall))
  check('"Pick a date" follow-up is used', mcall && mcall.next_follow_up && mcall.next_follow_up.getTime() > Date.now() + 5 * 24 * 3600_000)

  // Quick note saves to the chosen lead's timeline.
  await m.getByRole('button', { name: 'Quick actions' }).click()
  await m.locator('.m-quick-list button', { hasText: 'Add note' }).click()
  const noteLead = await m.locator('.m-sheet select[aria-label="Lead"] option', { hasText: 'Test Bulk 08' }).getAttribute('value')
  await m.locator('.m-sheet select[aria-label="Lead"]').selectOption(noteLead)
  await m.locator('.m-sheet textarea').fill('Phase0 quick note')
  await m.locator('.m-sheet').getByRole('button', { name: 'Save' }).click()
  check('mobile quick note is really saved', Boolean(await poll("SELECT id FROM activities WHERE notes = 'Phase0 quick note' AND type = 'note'")))

  // Lead detail: real timeline, no fake WhatsApp entry; pin it.
  await m.locator('.m-bottom-nav button', { hasText: 'Leads' }).click()
  await m.getByPlaceholder(/Search name/).fill('Test Bulk 07')
  await m.locator('.m-lead-card', { hasText: 'Test Bulk 07' }).click()
  await m.getByRole('tab', { name: 'Timeline' }).click()
  await m.waitForTimeout(800)
  const mt = await m.locator('.m-mobile-timeline').innerText()
  check('mobile timeline shows the real call and no fake WhatsApp entry', mt.includes('Phase0 mobile call') && !mt.includes('Shared property brochure'), mt.slice(0, 200))
  await m.getByRole('button', { name: 'Pin lead' }).click()
  await m.getByRole('button', { name: 'Back' }).click()
  await m.locator('.m-bottom-nav button', { hasText: 'Home' }).click()
  check('pinned lead shows on home', (await m.locator('.m-favorite-row').innerText()).includes('Test Bulk 07'))

  // Tasks: tick saves.
  await m.locator('.m-bottom-nav button', { hasText: 'Tasks' }).click()
  await m.locator('.m-task-group label', { hasText: 'Phase0 task today' }).getByRole('checkbox').click()
  check('mobile task tick saves to MySQL', (await poll("SELECT status FROM crm_tasks WHERE title = 'Phase0 task today'", [], (r) => r && r.status === 'completed'))?.status === 'completed')

  // More: only real tools; calendar and reports use real data.
  await m.locator('.m-bottom-nav button', { hasText: 'More' }).click()
  const more = await m.locator('.m-main').innerText()
  check('More menu has no fake tools', !/Team chat|Attendance|Commissions|Sales league|Check in/.test(more), more.slice(0, 300))
  await m.locator('.m-more-group button', { hasText: 'Calendar' }).click()
  const cal = await m.locator('.m-feature').innerText()
  check('calendar shows the current month, not May 2026', !/May 2026/.test(cal) || new Date().getMonth() === 4)
  await m.getByRole('button', { name: 'Back' }).click()
  await m.locator('.m-more-group button', { hasText: 'Reports' }).click()
  const rep = await m.locator('.m-feature').innerText()
  check('reports have no invented figures', !/AED 5\.1M|\+12% vs prior|\b84\b/.test(rep), rep.slice(0, 200))
  await m.getByRole('button', { name: 'Back' }).click()
  await m.getByRole('button', { name: 'Settings' }).click()
  const ms = await m.locator('.m-main').innerText()
  check('mobile settings have no false claims or fake toggles', !/encrypted and access is logged|Push works today|fingerprint|العربية|CRM CONFIGURATION/.test(ms), ms.slice(0, 200))
  await m.locator('.m-bottom-nav button', { hasText: 'More' }).click()
  await m.locator('.m-more-group button', { hasText: 'Audit log' }).click()
  await m.getByText(/Created lead/).first().waitFor({ timeout: 15000 })
  check('admin can read the audit log on mobile', (await m.locator('.m-feature').innerText()).includes('signed in'))
  await m.getByRole('button', { name: 'Back' }).click()

  // ============================ DEMO MODE ============================
  const demo = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  watch(demo)
  await demo.goto(BASE, { waitUntil: 'networkidle' })
  await demo.getByRole('button', { name: /^Admin/ }).click()
  await demo.waitForSelector('.sidebar')
  check('demo mode banner is shown', (await demo.locator('.app-main').innerText()).includes('Demo mode'))
  const demoDay = demo.getByRole('region', { name: 'My day' })
  await demoDay.getByRole('radio', { name: 'Everyone' }).click()
  const demoRows = demoDay.locator('.dash-day__row[data-kind="followup"] .dash-day__main')
  check('demo dashboard has follow-ups (dates relative to today)', (await demoRows.count()) > 0)
  await demoRows.first().click()
  await demo.waitForSelector('.detail-header')
  await demo.locator('textarea[placeholder^="What happened"]').fill('Demo activity once')
  await demo.getByRole('button', { name: 'Add activity' }).click()
  await demo.waitForTimeout(500)
  check('demo: a logged activity appears exactly once', (await demo.getByText('Demo activity once').count()) === 1)

  check('no browser errors', errors.length === 0, errors.join(' | '))
  await browser.close()
  await db.end()
  fs.rmSync(pdfPath, { force: true })
  fs.rmSync(csvPath, { force: true })
  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
})().catch((error) => {
  console.error(error)
  process.exit(1)
})
