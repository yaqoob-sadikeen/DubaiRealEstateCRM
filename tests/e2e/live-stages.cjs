// Automatic stage changes against MySQL: an agent logs calls and a WhatsApp on
// their lead and it moves forward (with a timeline note and audit entry); the
// admin switches a rule off and on in Settings; a lead going cold shows in the
// phone's My day under "Still interested?". Needs fixtures (live-fixtures.cjs setup).
//   node --env-file=.env.local <this file>
const { BASE, OUTPUT_DIR, launchBrowser, assertLocalDatabase, connectDb, passTwoStep } = require('./lib.cjs')
assertLocalDatabase()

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
  const poll = async (sql, args, ok = (row) => Boolean(row)) => {
    let row
    for (let i = 0; i < 40; i++) {
      row = await one(sql, args)
      if (ok(row)) return row
      await wait(250)
    }
    return row
  }
  // Leave the workspace's own rules as they were.
  const savedRules = await one("SELECT value FROM workspace_settings WHERE `key` = 'stage_rules'")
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
  const lead = await one("SELECT id FROM leads WHERE name = 'Test Lead A1'")

  try {
    // ===================== Agent logs calls; the lead moves on =====================
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    watch(page)
    await signIn(page, 'agenta1', '.sidebar')
    await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()
    await page.locator('.leads-table tbody tr', { hasText: 'Test Lead A1' }).first().click()
    await page.waitForSelector('.detail-header')
    const logActivity = async (type, notes, result) => {
      await page.getByLabel('Activity type').selectOption({ label: type })
      if (result) await page.getByLabel('Call result').selectOption({ label: result })
      await page.locator('.add-activity textarea').fill(notes)
      await page.getByRole('button', { name: 'Add activity' }).click()
      const toast = page.locator('.desktop-toast')
      await toast.waitFor()
      const text = await toast.innerText()
      await toast.waitFor({ state: 'detached', timeout: 6000 })
      return text
    }
    await logActivity('Call', 'Driving, will call back', 'Call back later')
    let row = await poll('SELECT stage, missed_calls FROM leads WHERE id = ?', [lead.id], (r) => r.missed_calls === 1)
    check('unanswered call: counted, stage unchanged', row.stage === 'new' && row.missed_calls === 1, JSON.stringify(row))
    const toast = await logActivity('WhatsApp', 'Sent the Marina brochure')
    row = await poll('SELECT stage FROM leads WHERE id = ?', [lead.id], (r) => r.stage === 'contacted')
    check('WhatsApp logged: moves to Contacted in the database', row.stage === 'contacted' && toast.includes('moved to Contacted'), toast)
    const note = await one("SELECT notes, author_id FROM activities WHERE lead_id = ? AND summary = 'Stage changed automatically'", [lead.id])
    check('timeline note saved without an author', note && note.notes === 'Moved to Contacted automatically: WhatsApp logged.' && note.author_id === null, JSON.stringify(note))
    const audit = await one("SELECT actor_name, changes FROM audit_log WHERE entity_id = ? AND summary LIKE '%automatically%'", [lead.id])
    check('audit log records the move and who caused it', audit && audit.actor_name === 'Test agentA1' && JSON.stringify(audit.changes).includes('contacted'), JSON.stringify(audit))
    // After a reload the timeline still says "Automatic".
    await page.reload({ waitUntil: 'networkidle' })
    await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()
    await page.locator('.leads-table tbody tr', { hasText: 'Test Lead A1' }).first().click()
    await page.locator('.timeline-item', { hasText: 'Moved to Contacted automatically' }).waitFor()
    check('timeline shows "Automatic" after a reload', (await page.locator('.timeline-item', { hasText: 'Moved to Contacted automatically' }).innerText()).includes('Automatic'))
    // An answered call resets the unanswered count.
    await logActivity('Call', 'Wants a 2-bed in the Marina', 'Answered')
    row = await poll('SELECT missed_calls FROM leads WHERE id = ?', [lead.id], (r) => r.missed_calls === 0)
    check('answered call: unanswered count back to 0', row.missed_calls === 0, JSON.stringify(row))

    // ===================== Admin switches a rule =====================
    const admin = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    watch(admin)
    await signIn(admin, 'admin', '.sidebar')
    await admin.locator('.sidebar').getByRole('button', { name: /Settings/ }).click()
    await admin.getByRole('radio', { name: 'Pipeline & sources' }).click()
    const rules = admin.getByRole('region', { name: 'Automatic stage changes' })
    await rules.getByRole('switch', { name: 'Going-cold reminders' }).click()
    const off = await poll("SELECT value FROM workspace_settings WHERE `key` = 'stage_rules'", [], (r) => r && r.value.cold === false)
    check('admin: switching off is saved', off && off.value.cold === false, JSON.stringify(off))
    const auditRule = await one("SELECT summary FROM audit_log WHERE action = 'settings.stage_rules' ORDER BY created_at DESC LIMIT 1")
    check('admin: rule change is audited', auditRule && auditRule.summary === 'Changed the automatic stage rules')
    await rules.getByRole('switch', { name: 'Going-cold reminders' }).click()
    const on = await poll("SELECT value FROM workspace_settings WHERE `key` = 'stage_rules'", [], (r) => r && r.value.cold === true)
    check('admin: switching back on is saved', on && on.value.cold === true)

    // ===================== Going cold: phone My day =====================
    await db.query("UPDATE leads SET missed_calls = 3, next_follow_up = NULL, stage = 'contacted' WHERE id = ?", [lead.id])
    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage()
    watch(phone)
    await signIn(phone, 'agenta1', '.m-my-day')
    const cold = phone.getByRole('region', { name: 'Still interested?' })
    await cold.waitFor({ timeout: 10000 })
    const coldText = await cold.innerText()
    check('phone: lead going cold listed under "Still interested?"', coldText.includes('Test Lead A1') && coldText.includes('3 unanswered calls in a row'), coldText)
    await phone.screenshot({ path: `${OUTPUT_DIR}/phone-still-interested.png`, fullPage: true })
    await cold.getByRole('button', { name: 'Follow up with Test Lead A1 tomorrow' }).click()
    row = await poll('SELECT next_follow_up FROM leads WHERE id = ?', [lead.id], (r) => r.next_follow_up !== null)
    check('phone: "follow up tomorrow" plans the next step', row.next_follow_up !== null)
    await cold.waitFor({ state: 'detached', timeout: 10000 }).catch(() => {})
    check('phone: the lead leaves the list once a follow-up is planned', !(await phone.getByRole('region', { name: 'Still interested?' }).isVisible()))

    const relevant = errors.filter((e) => !/favicon/.test(e))
    check('no page errors', relevant.length === 0, relevant.join(' | '))
  } catch (error) {
    check('suite ran to the end', false, error.stack || String(error))
  } finally {
    if (savedRules) await db.query("UPDATE workspace_settings SET value = ? WHERE `key` = 'stage_rules'", [JSON.stringify(savedRules.value)])
    else await db.query("DELETE FROM workspace_settings WHERE `key` = 'stage_rules'")
    await db.end()
    await browser.close()
  }
  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
})()
