// Commission payouts and statements, bulk archive, the notifications panel
// closing on an outside click, the calendar link settings and the two-step
// settings, on desktop and phone, in the browser-only demo. (Older closed leads,
// real calendar links and two-step codes need a server: live-extras.cjs.)
const { BASE, OUTPUT_DIR, launchBrowser } = require('./lib.cjs')
const OUT = OUTPUT_DIR
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

const login = async (page, role) => {
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.evaluate(() => {
    localStorage.setItem('svish-desktop-theme', 'Light')
    localStorage.setItem('svish-theme', 'Light')
  })
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.getByRole('button', { name: new RegExp(`^${role}`) }).click()
}
const dubaiMonth = (iso) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit' }).format(new Date(iso))

;(async () => {
  const browser = await launchBrowser()
  const errors = []
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  }

  // ============================ DESKTOP (admin) ============================
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  watch(page)
  await login(page, 'Admin')
  await page.waitForSelector('.sidebar')
  check('demo admin goes straight in (no two-step code)', (await page.getByRole('form', { name: 'Two-step sign-in' }).count()) === 0)

  // --- Notifications panel closes on a click outside ---
  await page.locator('.topbar-actions .bell-ring-btn').click()
  await page.locator('.desktop-notifications').waitFor()
  await page.locator('.desktop-notifications').click({ position: { x: 20, y: 20 } })
  check('notifications: clicking inside keeps the panel open', (await page.locator('.desktop-notifications').count()) === 1)
  await page.mouse.click(700, 500)
  await page.locator('.desktop-notifications').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {})
  check('notifications: a click outside closes the panel', (await page.locator('.desktop-notifications').count()) === 0)

  // --- Bulk archive ---
  await page.locator('.sidebar nav').getByRole('button', { name: 'Leads' }).click()
  await page.locator('.leads-table tbody tr').first().waitFor()
  check('leads: no "Older closed" tab in the demo', (await page.locator('.saved-tabs button', { hasText: 'Older closed' }).count()) === 0)
  const before = await page.locator('.leads-table tbody tr').count()
  const names = []
  for (const index of [0, 1]) {
    const row = page.locator('.leads-table tbody tr').nth(index)
    names.push((await row.locator('strong').first().innerText()).trim())
    await row.getByRole('checkbox').check()
  }
  const bulk = page.locator('.bulkbar')
  check('bulk bar: Archive button', await bulk.getByRole('button', { name: 'Archive' }).isVisible())
  await bulk.screenshot({ path: `${OUT}/bulk-archive-bar.png` })
  page.once('dialog', (d) => d.accept())
  await bulk.getByRole('button', { name: 'Archive' }).click()
  await page.locator('.bulkbar').waitFor({ state: 'detached', timeout: 10000 })
  const gone = await Promise.all(names.map((name) => page.locator('.leads-table tbody tr', { hasText: name }).count()))
  check('bulk archive: both leads leave the list', gone.every((n) => n === 0), names.join(', '))
  await page.getByRole('button', { name: 'Archived', exact: true }).click()
  const archived = page.getByRole('dialog', { name: 'Archived leads' })
  await archived.locator('li').first().waitFor()
  check('bulk archive: both are in Archived', (await archived.locator('li').count()) === 2)
  await archived.getByRole('button', { name: `Restore ${names[0]}` }).click()
  await archived.getByRole('button', { name: 'Close', exact: true }).click()
  check('restore after bulk archive: back in the list', (await page.locator('.leads-table tbody tr').count()) === before - 1)

  // --- Commission payouts ---
  await page.locator('.sidebar nav').getByRole('button', { name: 'Deals' }).click()
  const panel = page.getByRole('region', { name: 'Commission payouts' })
  await panel.waitFor()
  const owedRow = panel.locator('tbody tr').first()
  const rowText = await owedRow.innerText()
  check('payouts panel: an agent is owed part of their share', /Owed|AED/.test(rowText) && !rowText.includes('AED 0\t'), rowText.replace(/\s+/g, ' '))
  await panel.screenshot({ path: `${OUT}/payouts-panel.png` })

  // Statement for that agent, in the month the demo payout was made.
  await owedRow.getByRole('button', { name: /^Statement for/ }).click()
  const statement = page.getByRole('dialog', { name: 'Commission statement' })
  await statement.waitFor()
  const paidMonth = dubaiMonth(new Date(Date.now() - 3 * 86_400_000).toISOString())
  await statement.getByRole('combobox', { name: 'Statement month' }).selectOption(paidMonth)
  const statementText = await statement.innerText()
  check('statement: lists the payout made that month', statementText.includes('TRF-2207') && statementText.includes('Total paid'), statementText.slice(0, 200))
  check('statement: shows what is still owed', statementText.includes('Total owed'))
  check('statement: can be printed or saved as PDF', await statement.getByRole('button', { name: 'Print or save as PDF' }).isVisible())
  await statement.screenshot({ path: `${OUT}/payout-statement.png` })
  await statement.getByRole('button', { name: 'Close', exact: true }).first().click()

  // Record the rest from the completed deal.
  await page.getByRole('combobox', { name: 'Deal stage' }).selectOption('completed')
  await page.locator('button', { hasText: 'Completed' }).first().click()
  const dealDialog = page.getByRole('dialog').filter({ has: page.getByRole('region', { name: 'Agent payouts' }) })
  const payouts = dealDialog.getByRole('region', { name: 'Agent payouts' })
  await payouts.waitFor()
  check('deal: shows the payout already made', (await payouts.innerText()).includes('TRF-2207'))
  await payouts.getByRole('button', { name: '+ Record payout' }).click()
  const form = page.getByRole('dialog', { name: 'Record payout' })
  const amount = form.getByLabel('Amount (AED)')
  const suggested = Number((await amount.inputValue()).replace(/,/g, ''))
  check('record payout: suggests what is owed', suggested > 0, String(suggested))
  await amount.fill(String(suggested * 10))
  await form.getByRole('button', { name: 'Save payout' }).click()
  check('record payout: refuses more than the share', await form.getByRole('alert').isVisible())
  await amount.fill(String(suggested))
  await form.getByLabel('Reference').fill('TRF-9001')
  await form.getByRole('button', { name: 'Save payout' }).click()
  await form.waitFor({ state: 'detached', timeout: 10000 })
  check('record payout: listed on the deal', (await payouts.innerText()).includes('TRF-9001'))
  check('record payout: nothing owed now', !(await payouts.innerText()).includes('owed AED'))
  await dealDialog.screenshot({ path: `${OUT}/deal-payouts.png` })
  page.once('dialog', (d) => d.accept())
  await dealDialog.getByRole('button', { name: 'Delete', exact: true }).click()
  check('deal with payouts cannot be deleted', (await dealDialog.getByRole('alert').innerText()).includes('Cancel the deal'))
  await dealDialog.getByRole('button', { name: 'Close', exact: true }).last().click()

  // --- Settings: calendar link and two-step sign-in ---
  await page.locator('.sidebar nav').getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('radio', { name: 'Calendar' }).click()
  const cal = page.getByRole('region', { name: 'Calendar link' })
  await cal.waitFor()
  check('settings: Calendar explains the private link', (await cal.innerText()).includes('Google, Apple or Outlook'))
  check('settings: calendar links need a real account in the demo', (await cal.innerText()).includes('need a real account'))
  await page.getByRole('radio', { name: 'Security' }).click()
  const twoStep = page.getByRole('region', { name: 'Two-step sign-in' })
  await twoStep.waitFor()
  check('settings: admins see two-step sign-in under Security', (await twoStep.innerText()).includes('authenticator app'))
  await ctx.close()

  // --- Agents: their own payouts, no Record payout ---
  const actx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const agent = await actx.newPage()
  watch(agent)
  await login(agent, 'Agent')
  await agent.waitForSelector('.sidebar')
  await agent.locator('.sidebar nav').getByRole('button', { name: 'Deals' }).click()
  await agent.locator('.ui-scope').first().waitFor()
  const agentPanel = agent.getByRole('region', { name: 'Commission payouts' })
  if (await agentPanel.count()) {
    check('agent: sees “Your commission payouts”', (await agentPanel.innerText()).includes('Your commission payouts'))
  } else check('agent: no payouts panel when they have no paid commission', true)
  check('agent: no bulk Archive or Record payout', (await agent.getByRole('button', { name: '+ Record payout' }).count()) === 0)
  await agent.locator('.sidebar nav').getByRole('button', { name: 'Settings' }).click()
  await agent.getByRole('radio', { name: 'Security' }).click()
  check('agent: no two-step section', (await agent.getByRole('region', { name: 'Two-step sign-in' }).count()) === 0)
  await actx.close()

  // ============================ PHONE (manager) ============================
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const m = await mctx.newPage()
  watch(m)
  await login(m, 'Manager')
  await m.waitForSelector('.m-bottom-nav')
  await m.locator('.m-bottom-nav button', { hasText: 'More' }).click()
  await m.getByRole('button', { name: 'Deals' }).click()
  const mPanel = m.getByRole('region', { name: 'Commission payouts' })
  await mPanel.waitFor({ timeout: 10000 })
  const mBox = await mPanel.boundingBox()
  check('phone: payouts panel fits the screen', mBox && mBox.x >= 0 && mBox.x + mBox.width <= 390, JSON.stringify(mBox))
  await m.screenshot({ path: `${OUT}/payouts-phone.png`, fullPage: true })
  await m.getByRole('button', { name: 'Back' }).click()
  await m.locator('.m-more-page').waitFor()
  await m.getByRole('button', { name: 'Settings' }).first().click()
  const mCal = m.getByRole('region', { name: 'Calendar link' })
  await mCal.waitFor({ timeout: 10000 })
  check('phone: Settings has the calendar link section', (await mCal.innerText()).includes('Google, Apple or Outlook'))
  await mctx.close()

  const relevant = errors.filter((e) => !/favicon|Failed to load resource/.test(e))
  check('no page errors', relevant.length === 0, relevant.join(' | '))
  await browser.close()
  const failed = results.filter((r) => !r.ok).length
  console.log(`\n${results.length - failed}/${results.length} checks passed`)
  process.exit(failed ? 1 : 0)
})()
