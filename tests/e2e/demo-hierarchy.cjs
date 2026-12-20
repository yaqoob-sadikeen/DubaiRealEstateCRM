// The brokerage hierarchy (admin → managers → their agents) on the Team page,
// admins never owning leads, and winning a lead only through "Convert to deal".
const { autoConfirm, BASE, OUTPUT_DIR, launchBrowser } = require('./lib.cjs')
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const sectionNames = (page) => page.locator('.team-section .team-section-head h2').allInnerTexts()
const namesIn = (page, title) => page.getByRole('region', { name: title, exact: true }).locator('.team-card h2').allInnerTexts()

/** Fills the deal form opened by "Convert to deal" and saves it. */
const convert = async (page, leadName) => {
  const dialog = page.getByRole('dialog', { name: `Convert ${leadName} to a deal` })
  await dialog.waitFor({ timeout: 5000 })
  await dialog.getByLabel('Deal title').fill('Marina Vista · Unit 1204')
  await dialog.getByLabel('Price (AED)').fill('2400000')
  await dialog.getByRole('button', { name: 'Convert to deal' }).click()
  return dialog
}

;(async () => {
  const browser = await launchBrowser()
  const errors = []
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()))
  }
  const desktop = async (role) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    watch(page)
    await autoConfirm(page)
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
    await page.getByRole('button', { name: new RegExp(`^${role}`) }).click()
    await page.waitForSelector('.sidebar')
    return { ctx, page }
  }

  // ================= Admin =================
  let { ctx, page } = await desktop('Admin')
  await page.locator('.sidebar nav button', { hasText: 'Team' }).click()
  await page.locator('.team-section').first().waitFor()
  const sections = await sectionNames(page)
  check(
    'admin sees the admin, each manager’s team and agents without a manager',
    JSON.stringify(sections) === JSON.stringify(['Admin', 'Nadia Rahman’s team', 'Suhail Sadikeen’s team', 'Not under a manager']),
    sections.join(' | '),
  )
  check('Suhail’s team lists him and his agents', JSON.stringify(await namesIn(page, 'Suhail Sadikeen’s team')) === JSON.stringify(['Suhail Sadikeen', 'Kavindi Perera', 'Leila Haddad', 'Rohan Shah']))
  check('Priya is not under a manager yet', JSON.stringify(await namesIn(page, 'Not under a manager')) === JSON.stringify(['Priya Nair']))
  await page.screenshot({ path: `${OUTPUT_DIR}/team-hierarchy-admin.png`, fullPage: true })

  // Admins own no leads, and agents outside a team can't own one either.
  await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()
  await page.getByRole('button', { name: /Add lead/ }).first().click()
  const owner = page.locator('.drawer').getByLabel('Assigned to')
  const ownerOptions = await owner.locator('option').allTextContents()
  check('admin isn’t offered as a lead owner', !ownerOptions.some((o) => o.startsWith('Vishwa')), ownerOptions.join(', '))
  check('agents without a manager aren’t offered either', !ownerOptions.includes('Priya Nair'), ownerOptions.join(', '))
  check('the admin’s new lead starts with no owner chosen', (await owner.inputValue()) === '')
  await page.getByPlaceholder('e.g. Priya Sharma').fill('Admin Owner Check')
  await page.getByPlaceholder('Phone number').fill('50 765 1111')
  await page.getByRole('button', { name: 'Add lead' }).last().click()
  check('saving without an owner asks for a manager or agent', (await page.locator('.drawer').innerText()).includes('Choose a manager or agent to own this lead.'))
  await page.locator('.drawer').getByRole('button', { name: 'Close' }).first().click().catch(() => {})

  // The admin moves Priya into Nadia's team.
  await page.locator('.sidebar nav button', { hasText: 'Team' }).click()
  await page.getByLabel('Manager for Priya Nair').selectOption({ label: 'Nadia Rahman' })
  await page.getByText('Priya Nair now works under Nadia Rahman').first().waitFor({ timeout: 5000 })
  check('admin can put an agent under a manager', (await namesIn(page, 'Nadia Rahman’s team')).includes('Priya Nair'))
  check('…and she leaves "Not under a manager"', !(await namesIn(page, 'Not under a manager')).includes('Priya Nair'))
  await ctx.close()

  // ================= Manager =================
  ;({ ctx, page } = await desktop('Manager'))
  await page.locator('.sidebar nav button', { hasText: 'Team' }).click()
  await page.locator('.team-section').first().waitFor()
  check('manager sees their team and the agents without a manager', JSON.stringify(await sectionNames(page)) === JSON.stringify(['Your team', 'Agents without a manager']))
  const visible = await page.locator('.team-card h2').allInnerTexts()
  check('…but not the other manager’s team or the admin', !visible.some((n) => /Nadia|Omar|Vishwa/.test(n)), visible.join(', '))
  const priya = page.locator('.team-card', { hasText: 'Priya Nair' })
  await priya.getByRole('button', { name: 'Add to my team' }).click()
  await page.getByText('Priya Nair now works under Suhail Sadikeen').first().waitFor({ timeout: 5000 })
  check('manager adds an agent to their team', (await namesIn(page, 'Your team')).includes('Priya Nair'))
  await page.locator('.team-card', { hasText: 'Priya Nair' }).getByRole('button', { name: 'Remove from my team' }).click()
  await page.getByText('Priya Nair no longer works under a manager').first().waitFor({ timeout: 5000 })
  check('manager lets an agent go', (await namesIn(page, 'Agents without a manager')).includes('Priya Nair'))

  // Convert to deal from the bottom of a lead.
  await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()
  const row = page.locator('.leads-table tbody tr').filter({ hasNotText: /Won|Lost/ }).first()
  const leadName = (await row.locator('.name-cell strong').innerText()).trim()
  await row.click()
  await page.waitForSelector('.detail-header')
  const stageOptions = await page.getByLabel('Stage', { exact: true }).locator('option').allTextContents()
  check('the stage list has no "Won"', stageOptions.length > 0 && !stageOptions.includes('Won'), stageOptions.join(', '))
  const button = page.locator('.convert-deal').getByRole('button', { name: 'Convert to deal' })
  check('"Convert to deal" sits at the bottom of the lead', (await button.count()) === 1)
  await page.screenshot({ path: `${OUTPUT_DIR}/lead-convert-button.png`, fullPage: true })
  await button.click()
  await convert(page, leadName)
  await page.getByText(`${leadName} converted to a deal`).first().waitFor({ timeout: 5000 })
  // The new deal opens straight away, ready for its payment schedule.
  const opened = page.getByRole('dialog', { name: 'Marina Vista · Unit 1204' })
  await opened.waitFor({ timeout: 5000 })
  check('converting creates the deal and opens it', true)
  await opened.getByRole('button', { name: 'Close' }).last().click()
  check('the deal is listed on the lead', (await page.locator('.info-card', { hasText: 'Marina Vista · Unit 1204' }).count()) > 0)
  check('…and marks the lead Won', (await page.getByLabel('Stage', { exact: true }).inputValue()) === 'Won')
  check('…and the convert button goes away', (await page.locator('.convert-deal').count()) === 0)

  // Dropping a card on Won in the pipeline opens the same form instead of moving it.
  await page.locator('.sidebar nav button', { hasText: 'Pipeline' }).click()
  const column = (stage) => page.locator('.kanban-col').filter({ has: page.locator('.kanban-head strong', { hasText: new RegExp(`^${stage}$`) }) })
  const card = column('Contacted').locator('.kanban-card').first()
  const cardName = (await card.locator('strong').first().innerText()).trim()
  // Real drag events on exactly this card (a synthetic mouse drag can pick up a neighbour).
  const transfer = await page.evaluateHandle(() => new DataTransfer())
  await card.dispatchEvent('dragstart', { dataTransfer: transfer })
  await column('Won').dispatchEvent('dragover', { dataTransfer: transfer })
  await column('Won').dispatchEvent('drop', { dataTransfer: transfer })
  const pipeDialog = page.getByRole('dialog', { name: `Convert ${cardName} to a deal` })
  await pipeDialog.waitFor({ timeout: 5000 })
  check('dropping a lead on Won asks to convert it to a deal', true)
  await pipeDialog.getByRole('button', { name: 'Cancel' }).click()
  check('cancelling leaves the lead where it was', (await column('Contacted').innerText()).includes(cardName))
  check('…and Won is unchanged', !(await column('Won').innerText()).includes(cardName))
  await ctx.close()

  // ================= Phone (manager) =================
  ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const m = await ctx.newPage()
  watch(m)
  await m.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await m.getByRole('button', { name: /^Manager/ }).click()
  await m.locator('.m-bottom-nav button', { hasText: 'Leads' }).click()
  const phoneCard = m.locator('.m-lead-card').filter({ hasNotText: /Won|Lost/ }).first()
  const phoneLead = (await phoneCard.locator('.m-lead-top strong').innerText()).trim()
  await phoneCard.click()
  const phoneStages = await m.getByLabel('Stage', { exact: true }).locator('option').allTextContents()
  check('phone stage list has no "Won"', phoneStages.length > 0 && !phoneStages.includes('Won'), phoneStages.join(', '))
  const phoneButton = m.locator('.m-convert-deal').getByRole('button', { name: 'Convert to deal' })
  check('phone lead has "Convert to deal" at the bottom', (await phoneButton.count()) === 1)
  await phoneButton.scrollIntoViewIfNeeded()
  await m.screenshot({ path: `${OUTPUT_DIR}/phone-convert-button.png` })
  await phoneButton.click()
  await convert(m, phoneLead)
  await m.locator('.m-toast', { hasText: `${phoneLead} converted to a deal` }).waitFor({ timeout: 5000 })
  await m.getByRole('dialog', { name: 'Marina Vista · Unit 1204' }).getByRole('button', { name: 'Close' }).last().click()
  check('converting on the phone marks the lead Won', (await m.getByLabel('Stage', { exact: true }).inputValue()) === 'Won')
  await ctx.close()

  check('no browser errors', errors.length === 0, errors.join(' | '))
  await browser.close()
  const failed = results.filter((r) => !r.ok).length
  console.log(`\n${results.length - failed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
})().catch((error) => {
  console.error(error)
  process.exit(1)
})
