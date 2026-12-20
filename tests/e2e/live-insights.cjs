// Merging duplicates, monthly targets, the hot lead score and the stage-time
// report against MySQL. The fixture leads share one phone number, so they show
// as duplicates of each other. Needs fixtures (live-fixtures.cjs setup).
//   node --env-file=.env.local <this file>
const { randomUUID } = require('node:crypto')
const { autoConfirm, BASE, OUTPUT_DIR, launchBrowser, assertLocalDatabase, connectDb, passTwoStep } = require('./lib.cjs')
assertLocalDatabase()

const DOMAIN = 'svish-test.example.com'
const PASSWORD = 'Test-Passw0rd-' + 'svish'
let passed = 0
let failed = 0
const check = (name, ok, detail = '') => {
  ok ? passed++ : failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : '  -> ' + String(detail).slice(0, 1500)}`)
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
  const keep = await one("SELECT id FROM leads WHERE name = 'Test Lead A1'")
  const dup = await one("SELECT id FROM leads WHERE name = 'Test Lead A2'")
  // An overdue task for the manager, so the bell has a notification to swipe away.
  // (Times are UTC: pass the time in rather than using MySQL's NOW().)
  const manager = await one('SELECT id FROM users WHERE email = ?', [`managera@${DOMAIN}`])
  const managerLead = await one("SELECT id, team_id FROM leads WHERE name = 'Test Lead A-manager'")
  await db.query(
    "INSERT INTO crm_tasks (id, title, lead_id, assignee_id, team_id, due_at, status) VALUES (?, 'Test Task overdue alert', ?, ?, ?, ?, 'open')",
    [randomUUID(), managerLead.id, manager.id, managerLead.team_id, new Date(Date.now() - 2 * 3600 * 1000)],
  )

  try {
    // ===================== Manager: merge a duplicate =====================
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    watch(page)
    await signIn(page, 'managera', '.sidebar')
    await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()
    await page.locator('.leads-table tbody tr .lead-score').first().waitFor()
    check('leads list shows a score for each open lead', (await page.locator('.leads-table tbody tr .lead-score').count()) >= 3)
    await page.locator('.leads-table tbody tr', { hasText: 'Test Lead A1' }).first().click()
    const dupes = page.getByRole('region', { name: 'Possible duplicates' })
    await dupes.waitFor({ timeout: 10000 })
    check('lead page spots the leads with the same phone', (await dupes.innerText()).includes('Test Lead A2'), await dupes.innerText())
    await dupes.getByRole('button', { name: 'Merge Test Lead A2 into this lead' }).click()
    await page.getByRole('dialog', { name: 'Merge duplicate lead' }).getByRole('button', { name: 'Merge leads' }).click()
    const archived = await poll('SELECT archived_at FROM leads WHERE id = ?', [dup.id], (r) => r && r.archived_at)
    check('merge: the duplicate is archived, not deleted', archived && archived.archived_at)
    const task = await one("SELECT lead_id FROM crm_tasks WHERE title = 'Test Task A2'")
    check('merge: its task moved to the kept lead', task && task.lead_id === keep.id, JSON.stringify(task))
    const note = await one("SELECT notes FROM activities WHERE lead_id = ? AND summary = 'Merged duplicate lead'", [keep.id])
    check('merge: timeline note on the kept lead', note && note.notes.includes('Test Lead A2'))
    const audit = await one("SELECT summary FROM audit_log WHERE action = 'lead.merge' AND entity_id = ?", [keep.id])
    check('merge: audited', audit && audit.summary === 'Merged duplicate Test Lead A2 into Test Lead A1')
    await page.getByRole('button', { name: '‹ Back to leads' }).click()
    check('merge: the duplicate leaves the list', (await page.locator('.leads-table tbody tr', { hasText: 'Test Lead A2' }).count()) === 0)

    // ===================== Manager: targets =====================
    await page.locator('.sidebar nav button', { hasText: 'Dashboard' }).click()
    const targets = page.getByRole('region', { name: 'Targets & leaderboard' })
    await targets.getByRole('button', { name: 'Set targets' }).click()
    const editor = page.getByRole('dialog', { name: 'Set targets' })
    const names = await editor.getByRole('textbox', { name: /^Deals target for / }).evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')))
    check('targets: the manager sees only their agents', names.length === 2 && names.every((n) => /agentA[12]/.test(n)), names.join(', '))
    await editor.getByRole('textbox', { name: 'Deals target for Test agentA1' }).fill('4')
    await editor.getByRole('textbox', { name: 'Viewings target for Test agentA1' }).fill('9')
    await editor.getByRole('textbox', { name: 'Commission booked target for Test agentA1' }).fill('150000')
    await editor.getByRole('button', { name: 'Save targets' }).click()
    const saved = await poll(
      "SELECT t.deals, t.viewings, t.commission FROM sales_targets t JOIN users u ON u.id = t.user_id WHERE u.email = ?",
      [`agenta1@${DOMAIN}`],
      (r) => r && r.deals === 4,
    )
    check('targets: saved in the database', saved && saved.deals === 4 && saved.viewings === 9 && Number(saved.commission) === 150000, JSON.stringify(saved))

    // ===================== Reports: time in each stage =====================
    await page.locator('.sidebar nav button', { hasText: 'Reports' }).click()
    await page.getByRole('radio', { name: 'All time' }).click()
    const stageTime = page.locator('section', { has: page.getByRole('heading', { name: 'Time in each stage' }) })
    check('reports: time in each stage from real data', (await stageTime.innerText()).includes('Waiting now'))

    // ===================== Notifications: swipe to delete =====================
    await page.locator('.topbar-actions .bell-ring-btn').click()
    const alertRow = page.locator('.desktop-notifications .swipe-row', { hasText: 'Test Task overdue alert' })
    await alertRow.waitFor({ timeout: 10000 })
    await alertRow.locator('.swipe-row__toggle').focus()
    await page.keyboard.press('ArrowLeft')
    await wait(200)
    await page.keyboard.press('Enter')
    await wait(800)
    check('notifications: deleted from the bell', (await alertRow.count()) === 0)
    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForSelector('.topbar')
    await page.locator('.topbar-actions .bell-ring-btn').click()
    await page.locator('.desktop-notifications').waitFor()
    check('notifications: still deleted after a reload', (await page.locator('.desktop-notifications .swipe-row', { hasText: 'Test Task overdue alert' }).count()) === 0)
    await page.keyboard.press('Escape')
    await page.locator('.desktop-notifications').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
    check('notifications: Escape closes the panel', (await page.locator('.desktop-notifications').count()) === 0)

    // ===================== Manager: archived leads and Restore =====================
    await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()
    await page.locator('.leads-table tbody tr', { hasText: 'Test Lead A1' }).first().click()
    await autoConfirm(page)
    await page.locator('.danger-zone').getByRole('button', { name: 'Archive lead' }).click()
    const gone = await poll('SELECT archived_at FROM leads WHERE id = ?', [keep.id], (r) => r && r.archived_at)
    check('archive: saved', Boolean(gone && gone.archived_at))
    await page.locator('.leads-table').waitFor()
    await page.getByRole('button', { name: 'Archived', exact: true }).click()
    const archivedList = page.getByRole('dialog', { name: 'Archived leads' })
    const rowFor = (leadName) => archivedList.locator('li').filter({ has: page.locator('strong', { hasText: new RegExp(`^${leadName}$`) }) })
    const a1Row = rowFor('Test Lead A1')
    await a1Row.waitFor({ timeout: 10000 })
    check('archived list: shows who archived it', (await a1Row.innerText()).includes('by Test managerA'), await a1Row.innerText())
    const a2Row = rowFor('Test Lead A2')
    check('archived list: the merged duplicate says where it went', (await a2Row.innerText()).includes('Merged into Test Lead A1'), await a2Row.innerText())
    check('archived list: a merged duplicate has no Restore', (await a2Row.getByRole('button').count()) === 0)
    check('archived list: other teams\' leads are not shown', (await archivedList.locator('li', { hasText: 'Test Lead B' }).count()) === 0)
    await a1Row.getByRole('button', { name: 'Restore Test Lead A1' }).click()
    const back = await poll('SELECT archived_at FROM leads WHERE id = ?', [keep.id], (r) => r && !r.archived_at)
    check('restore: saved', back && back.archived_at === null)
    const restoreAudit = await poll("SELECT summary FROM audit_log WHERE action = 'lead.restore' AND entity_id = ?", [keep.id])
    check('restore: audited', restoreAudit && restoreAudit.summary === 'Restored archived lead Test Lead A1')
    await a1Row.waitFor({ state: 'detached', timeout: 10000 })
    await archivedList.getByRole('button', { name: 'Close', exact: true }).click()
    check('restore: the lead is back in the list', (await page.locator('.leads-table tbody tr', { hasText: 'Test Lead A1' }).count()) === 1)

    // ===================== Agent on the phone =====================
    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage()
    watch(phone)
    await signIn(phone, 'agenta1', '.m-bottom-nav')
    const mine = phone.getByRole('region', { name: 'Your targets' })
    await mine.waitFor()
    const text = await mine.innerText()
    check('phone: the agent sees the target their manager set', text.includes('0 / 4') && text.includes('0 / 9'), text.replace(/\n/g, ' | '))
    await phone.screenshot({ path: `${OUTPUT_DIR}/live-targets-phone.png`, fullPage: true })
    await phone.locator('.m-bottom-nav button', { hasText: 'More' }).click()
    await phone.locator('.m-more-page').waitFor()
    check('phone: agents have no Archived leads page', (await phone.getByRole('button', { name: 'Archived leads' }).count()) === 0)

    const relevant = errors.filter((e) => !/favicon/.test(e))
    check('no page errors', relevant.length === 0, relevant.join(' | '))
  } catch (error) {
    check('suite ran to the end', false, error.stack || String(error))
  } finally {
    await db.end()
    await browser.close()
  }
  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
})()
