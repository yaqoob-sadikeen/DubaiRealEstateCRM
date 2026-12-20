// The pages round against MySQL and Firebase: My day and Hot leads on the desktop
// dashboard, the Calendar page with a real follow-up, Reports' Excel download (and
// its audit entry), and the in-app "Are you sure?" dialog (Cancel keeps the lead).
// Needs fixtures (live-fixtures.cjs setup).
//   node --env-file=.env.local <this file>
const fs = require('fs')
const { BASE, OUTPUT_DIR, launchBrowser, assertLocalDatabase, connectDb, passTwoStep } = require('./lib.cjs')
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
  const signIn = async (page, who, ready = '.sidebar') => {
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
    await page.locator('input[type=email]').fill(`${who}@${DOMAIN}`)
    await page.locator('.password-wrap input').fill(PASSWORD)
    await page.getByRole('button', { name: /^Sign in/ }).click()
    if (who === 'admin') await passTwoStep(page, `admin@${DOMAIN}`, ready)
    await page.waitForSelector(ready, { timeout: 30000 })
  }
  const pageReady = (page) =>
    page.waitForFunction(() => !document.querySelector('[aria-label="Loading page"]'), null, { timeout: 20000 })

  const managerA = (await one('SELECT id FROM users WHERE email = ?', [`managera@${DOMAIN}`])).id
  const leadA1 = await one("SELECT id, next_follow_up FROM leads WHERE name = 'Test Lead A1'")

  try {
    // A follow-up for Test Lead A1 in two hours: it shows in My day (Everyone) and in the Calendar.
    await db.query('UPDATE leads SET next_follow_up = DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 2 HOUR) WHERE id = ?', [leadA1.id])

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
    const page = await ctx.newPage()
    watch(page)
    await signIn(page, 'managera')
    const nav = async (name) => {
      await page.locator('.sidebar nav').getByRole('button', { name, exact: true }).click()
      await pageReady(page)
    }

    // ===================== Dashboard =====================
    const day = page.getByRole('region', { name: 'My day' })
    await day.waitFor()
    await day.getByRole('radio', { name: 'Everyone' }).click()
    check('dashboard: My day (Everyone) lists the team’s follow-up', await day.getByText('Test Lead A1').first().isVisible())
    check('dashboard: Hot leads panel', await page.getByRole('region', { name: 'Hot leads' }).isVisible())

    // ===================== Calendar =====================
    await nav('Calendar')
    await page.getByRole('radio', { name: 'Everyone' }).click()
    const item = page.locator('.cal-item', { hasText: 'Follow up with Test Lead A1' })
    check('calendar: the real follow-up is in this week', (await item.count()) === 1)
    check('calendar: Mine hides an agent’s follow-up from the manager', await (async () => {
      await page.getByRole('radio', { name: 'Mine' }).click()
      const n = await item.count()
      await page.getByRole('radio', { name: 'Everyone' }).click()
      return n === 0
    })())
    await item.click()
    await page.waitForSelector('.detail-header')
    check('calendar: the item opens the lead', (await page.locator('.detail-header').innerText()).includes('Test Lead A1'))

    // ===================== "Are you sure?" =====================
    await page.locator('.danger-zone').getByRole('button', { name: 'Archive lead' }).click()
    const confirm = page.getByRole('alertdialog')
    await confirm.waitFor()
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await wait(500)
    const still = await one('SELECT archived_at FROM leads WHERE id = ?', [leadA1.id])
    check('dialog: Cancel keeps the lead (not archived)', still.archived_at === null)

    // ===================== Reports =====================
    await nav('Reports')
    await page.getByRole('radio', { name: 'Custom dates' }).click()
    await page.getByLabel('From', { exact: true }).fill('2026-01-01')
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Excel' }).click()])
    const file = `${OUTPUT_DIR}/live-report.xlsx`
    await download.saveAs(file)
    const bytes = fs.readFileSync(file)
    check('reports: Excel file downloads', bytes[0] === 0x50 && bytes[1] === 0x4b, download.suggestedFilename())
    check('reports: the file has no client names', !bytes.toString('latin1').includes('Test Lead A1'))
    const entry = await poll(
      "SELECT summary FROM audit_log WHERE actor_id = ? AND action = 'export.report' AND created_at > DATE_SUB(UTC_TIMESTAMP(), INTERVAL 2 MINUTE) ORDER BY created_at DESC LIMIT 1",
      [managerA],
    )
    check('reports: the download is in the audit log', Boolean(entry) && /^Downloaded the report for 1 Jan – \d+ \w+ 2026 as an Excel file$/.test(entry.summary), entry?.summary)
    await ctx.close()
  } catch (error) {
    check('run without crashing', false, error.message)
  } finally {
    await db.query('UPDATE leads SET next_follow_up = ? WHERE id = ?', [leadA1.next_follow_up, leadA1.id])
    await browser.close()
    await db.end()
  }
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
})()
