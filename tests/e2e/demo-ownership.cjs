// Every lead has an owner (no "Unassigned" anywhere), private notes are gone,
// and on the phone swiping a lead left offers "Mark as lost" with a reason.
const { BASE, OUTPUT_DIR, launchBrowser } = require('./lib.cjs')
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

/** Drags a phone lead card sideways with real touch events (negative dx = left), a frame apart like a finger. */
const swipe = async (card, dx) => {
  const fire = (type, step) =>
    card.evaluate(
      (el, [type, step, dx]) => {
        const box = el.getBoundingClientRect()
        const x = box.left + box.width / 2
        const t = new Touch({ identifier: 1, target: el, clientX: x + (dx * step) / 2, clientY: box.top + box.height / 2 })
        el.dispatchEvent(
          new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], changedTouches: [t] }),
        )
      },
      [type, step, dx],
    )
  await fire('touchstart', 0)
  await card.page().waitForTimeout(50)
  await fire('touchmove', 1)
  await card.page().waitForTimeout(50)
  await fire('touchmove', 2)
  await card.page().waitForTimeout(80)
  await fire('touchend', 2)
}

;(async () => {
  const browser = await launchBrowser()
  const errors = []
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()))
  }

  // ================= Desktop, as the manager =================
  const desk = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await desk.newPage()
  watch(page)
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.getByRole('button', { name: /^Manager/ }).click()
  await page.waitForSelector('.sidebar')

  const dashboard = await page.locator('.content').innerText()
  check('dashboard has no "Unassigned leads" panel', !/Unassigned/i.test(dashboard))
  const agentPanel = await page.locator('.agent-table').boundingBox()
  const snapshot = await page.locator('.pipeline-snapshot').boundingBox()
  check('"Leads by agent" fills the row it now has to itself', Math.abs(agentPanel.width - snapshot.width) < 2, `${agentPanel.width} vs ${snapshot.width}`)
  check(
    'demo leads all have an owner',
    !(await page.evaluate(() => document.body.innerText)).includes('Unassigned'),
  )

  await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()
  await page.locator('.saved-tabs button').first().waitFor()
  const tabs = await page.locator('.saved-tabs button').allInnerTexts()
  check('leads page has no "Unassigned" tab', tabs.length > 0 && !tabs.some((t) => /Unassigned/i.test(t)), tabs.join(' | '))

  // Bulk assign: no "Unassigned" choice and the button waits for a person.
  await page.locator('.leads-table tbody tr input[type=checkbox]').first().check()
  const bulkOptions = await page.getByLabel('Assign selected leads to').locator('option').allTextContents()
  check('bulk assign offers no "Unassigned"', !bulkOptions.some((o) => /Unassigned/i.test(o)), bulkOptions.join(', '))
  check('bulk assign lists the manager too', bulkOptions.includes('Suhail Sadikeen · Manager'), bulkOptions.join(', '))
  check('Assign waits until someone is chosen', await page.locator('.bulkbar').getByRole('button', { name: 'Assign' }).isDisabled())
  await page.locator('.bulkbar').getByRole('button', { name: 'Clear' }).click()

  // A new lead nobody is chosen for stays with the manager who adds it.
  await page.getByRole('button', { name: /Add lead/ }).first().click()
  const picker = page.locator('.drawer').getByLabel('Assigned to')
  await picker.waitFor()
  const pickerOptions = await picker.locator('option').allTextContents()
  check('lead form has no "Unassigned" choice', !pickerOptions.some((o) => /Unassigned/i.test(o)), pickerOptions.join(', '))
  const chosen = await picker.evaluate((el) => el.options[el.selectedIndex]?.text)
  check('new lead is assigned to the manager by default', chosen === 'Suhail Sadikeen · Manager', chosen)
  await page.getByPlaceholder('e.g. Priya Sharma').fill('Owner Check Client')
  await page.getByPlaceholder('Phone number').fill('50 765 4321')
  await page.locator('.field', { hasText: 'Budget max' }).locator('input').fill('1800000')
  await page.getByRole('button', { name: 'Add lead' }).last().click()
  const newRow = page.locator('.leads-table tbody tr', { hasText: 'Owner Check Client' })
  await newRow.first().waitFor({ timeout: 10000 })
  check('saved lead shows the manager as owner', ((await newRow.first().innerText()) || '').includes('Suhail Sadikeen'))

  // Lead detail: no private notes, and the owner can't be cleared.
  await newRow.first().click()
  await page.waitForSelector('.detail-header')
  const detailTabs = await page.locator('.activity-tabs button').allInnerTexts()
  check('lead detail has no Notes tab', !detailTabs.some((t) => /Notes/.test(t)), detailTabs.join(' | '))
  const detailOptions = await page.locator('.detail-assignment select').locator('option').allTextContents()
  check('lead detail "Assigned to" has no "Unassigned"', detailOptions.length > 1 && !detailOptions.some((o) => /Unassigned/i.test(o)), detailOptions.join(', '))
  await page.locator('.detail-assignment select').selectOption({ label: 'Leila Haddad' })
  await page.getByText('Owner Check Client assigned to Leila Haddad').first().waitFor({ timeout: 10000 })
  check('manager can hand the lead to an agent', true)
  await desk.close()

  // ================= Phone, as the manager =================
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const m = await ctx.newPage()
  watch(m)
  await m.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await m.getByRole('button', { name: /^Manager/ }).click()
  await m.locator('.m-bottom-nav').waitFor()
  check('phone home has no "Unassigned leads"', !/Unassigned/i.test(await m.locator('.m-main').innerText()))

  await m.locator('.m-bottom-nav button', { hasText: 'Leads' }).click()
  const chips = await m.locator('.m-view-chips button').allInnerTexts()
  check('phone lead views have no "Unassigned"', !chips.some((c) => /Unassigned/i.test(c)), chips.join(' | '))

  // Newest first keeps the card in place after it is marked lost (hottest first moves lost leads last).
  await m.getByLabel('Sort leads').selectOption('newest')
  const card = m.locator('.m-lead-card').first()
  const name = (await card.locator('.m-lead-top strong').innerText()).trim()
  await swipe(card, -100)
  const sheet = m.getByRole('dialog', { name, exact: true })
  await sheet.waitFor({ timeout: 5000 })
  check('swiping left opens the lead’s actions', true)
  const lostButton = sheet.getByRole('button', { name: 'Mark as lost' })
  check('swipe actions include "Mark as lost"', (await lostButton.count()) === 1)
  await m.waitForTimeout(600) // let the sheet finish sliding up
  await m.screenshot({ path: `${OUTPUT_DIR}/phone-swipe-actions.png` })
  await lostButton.click()
  const reasons = m.getByRole('dialog', { name: `Mark ${name} as lost`, exact: true })
  await reasons.waitFor({ timeout: 5000 })
  check('"Mark as lost" asks for the reason', (await reasons.getByRole('button', { name: 'Not interested' }).count()) === 1)
  await reasons.getByRole('button', { name: 'Not interested' }).click()
  await m.locator('.m-toast', { hasText: `${name} marked lost · Not interested` }).waitFor({ timeout: 10000 })
  check('lead is marked lost with the reason', true)
  const lostCard = m.locator('.m-lead-card', { hasText: name }).first()
  check('the card now shows Lost', /Lost/.test(await lostCard.innerText()))

  // A lost lead offers "Reopen lead" instead.
  await swipe(lostCard, -100)
  await m.getByRole('dialog', { name, exact: true }).waitFor({ timeout: 5000 })
  check('a lost lead’s actions offer "Reopen lead"', (await m.getByRole('dialog', { name, exact: true }).getByRole('button', { name: 'Reopen lead' }).count()) === 1)
  await m.getByRole('dialog', { name, exact: true }).getByRole('button', { name: 'Reopen lead' }).click()
  await m.locator('.m-toast', { hasText: `${name} reopened` }).waitFor({ timeout: 10000 })
  check('reopening works from the swipe actions', true)

  // Phone lead detail has no Notes tab.
  await m.locator('.m-lead-card', { hasText: name }).first().click()
  await m.locator('.m-segmented').first().waitFor({ timeout: 10000 })
  const phoneTabs = await m.locator('.m-segmented button').allInnerTexts()
  check('phone lead detail has no Notes tab', phoneTabs.length > 0 && !phoneTabs.some((t) => /^Notes$/.test(t.trim())), phoneTabs.join(' | '))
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
