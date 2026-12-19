const { BASE, OUTPUT_DIR, launchBrowser, assertLocalDatabase } = require('./lib.cjs')
const OUT = OUTPUT_DIR

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const pad = (n) => String(n).padStart(2, '0')
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

;(async () => {
  const browser = await launchBrowser()
  const errors = []
  const watch = (p) => {
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
    p.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()))
  }

  // ---------- Desktop: Tasks page "Add task" ----------
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  watch(page)
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.getByRole('button', { name: /^Manager/ }).click()
  await page.waitForSelector('.sidebar')
  await page.locator('.sidebar nav button', { hasText: 'Tasks' }).click()
  await page.getByRole('button', { name: /Add task/ }).first().click()
  const modal = page.locator('.task-editor')
  await modal.waitFor()

  const dateBtn = modal.getByRole('button', { name: /Due date|Pick a due date/ })
  // Same rule as defaultTaskDue(): 5 PM, or two hours ahead in the evening, or 9 AM tomorrow.
  const dubaiHour = (new Date().getUTCHours() + 4) % 24
  const defaultDay = dubaiHour >= 22 ? /Tomorrow/ : /Today/
  const expectedTime = dubaiHour < 15 ? '5:00 PM' : dubaiHour < 22 ? `${dubaiHour + 2 - 12}:00 PM` : '9:00 AM'
  check('default due date is today (tomorrow late at night)', defaultDay.test(await dateBtn.textContent()), await dateBtn.textContent())
  const timeInput = modal.getByRole('combobox', { name: 'Due time' })
  check(`default due time is ${expectedTime} (never already past)`, (await timeInput.inputValue()) === expectedTime, await timeInput.inputValue())

  // Open the calendar and pick a date 3 days from now
  await dateBtn.click()
  const cal = page.getByRole('dialog', { name: 'Choose due date' })
  await cal.waitFor()
  check('calendar opens', await cal.isVisible())
  const box = await cal.boundingBox()
  check('calendar is fully on screen', box && box.x >= 0 && box.x + box.width <= 1440 && box.y >= 0 && box.y + box.height <= 900, JSON.stringify(box))
  await page.screenshot({ path: `${OUT}/due-calendar.png` })
  const target = new Date()
  target.setDate(target.getDate() + 3)
  if (target.getMonth() !== new Date().getMonth()) await cal.getByRole('button', { name: 'Next month' }).click()
  await cal.locator(`[data-date="${keyOf(target)}"]`).click()
  check('calendar closes after picking', (await cal.count()) === 0)
  const expectedDay = target.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  check('picked date shown on button', (await dateBtn.textContent()).includes(expectedDay), await dateBtn.textContent())

  // Month navigation
  await dateBtn.click()
  const before = await cal.locator('strong').textContent()
  await cal.getByRole('button', { name: 'Next month' }).click()
  const after = await cal.locator('strong').textContent()
  check('next-month navigation', before !== after, `${before} → ${after}`)
  await page.keyboard.press('Escape')
  check('Escape closes calendar', (await cal.count()) === 0)
  check('Escape did not close the task modal', (await modal.count()) === 1)

  // Time wheel: turn the hour and minute wheels to 10:30 AM
  await timeInput.click()
  const wheel = page.getByRole('dialog', { name: 'Choose time' })
  await wheel.waitFor()
  check('time wheel opens', await wheel.isVisible(), `${await wheel.getByRole('spinbutton').count()} wheels`)
  await page.screenshot({ path: `${OUT}/due-time-wheel.png` })
  const turnTo = async (name, text, key = 'ArrowDown') => {
    const spin = wheel.getByRole('spinbutton', { name })
    await spin.focus()
    for (let i = 0; i < 30 && (await spin.getAttribute('aria-valuetext')) !== text; i++) await page.keyboard.press(key)
  }
  await turnTo('Hour', '10')
  await turnTo('Minute', '30')
  await turnTo('AM or PM', 'AM', 'ArrowUp')
  await wheel.getByRole('button', { name: 'Done' }).click()
  check('picked time on the wheel', (await timeInput.inputValue()) === '10:30 AM', await timeInput.inputValue())
  check('time wheel closes after Done', (await wheel.count()) === 0)

  // Typed time
  await timeInput.fill('3:45pm')
  await timeInput.press('Enter')
  check('typed "3:45pm" → 3:45 PM', (await timeInput.inputValue()) === '3:45 PM', await timeInput.inputValue())
  await timeInput.fill('14:05')
  await timeInput.press('Enter')
  check('typed "14:05" → 2:05 PM', (await timeInput.inputValue()) === '2:05 PM', await timeInput.inputValue())
  await timeInput.fill('9am')
  await timeInput.press('Tab')
  check('typed "9am" + Tab → 9:00 AM', (await timeInput.inputValue()) === '9:00 AM', await timeInput.inputValue())

  await timeInput.fill('10:30 AM')
  await timeInput.press('Enter')

  // Invalid time shows an error
  await timeInput.fill('25:99')
  await timeInput.press('Enter')
  const err = modal.getByRole('alert').first()
  check('invalid time shows an error', (await err.count()) > 0 && /Enter a time/.test(await err.textContent()))
  await timeInput.fill('10:30 AM')
  await timeInput.press('Enter')
  check('error clears after a valid time', (await modal.getByText(/Enter a time like/).count()) === 0)

  // Keyboard: arrow keys + Enter
  await timeInput.fill('')
  await timeInput.press('ArrowDown')
  await timeInput.press('ArrowDown')
  await timeInput.press('Enter')
  check('arrow keys start from the selected time (10:30 → 11:00)', (await timeInput.inputValue()) === '11:00 AM', await timeInput.inputValue())
  await timeInput.fill('10:30 AM')
  await timeInput.press('Enter')

  // Section auto-updates and save
  check('no manual Section dropdown (section follows the due date)', (await modal.locator('select').count()) === 1)
  await modal.getByPlaceholder('What needs to be done?').fill('Call developer about handover')
  await modal.locator('select').first().selectOption({ index: 1 })
  await modal.getByRole('button', { name: 'Save task' }).click()
  await page.waitForTimeout(500)
  check('modal closes on save', (await page.locator('.task-editor').count()) === 0)
  const row = page.locator('.task-row', { hasText: 'Call developer about handover' })
  const rowText = (await row.first().textContent()) || ''
  check('task saved with picked date & time', rowText.includes(`${expectedDay}, 10:30 AM`), rowText.trim().slice(0, 140))

  // Edit the saved task: picker re-opens with its date & time
  await row.first().locator('.icon-btn').click()
  await page.getByRole('button', { name: /Edit details/ }).click()
  const editModal = page.locator('.task-editor')
  const editTime = await editModal.getByRole('combobox', { name: 'Due time' }).inputValue()
  const editDate = await editModal.getByRole('button', { name: /Due date/ }).textContent()
  check('editing loads saved date & time', editTime === '10:30 AM' && editDate.includes(expectedDay), `${editDate} ${editTime}`)
  await editModal.getByRole('button', { name: 'Cancel' }).click()

  // ---------- Desktop: lead page Tasks tab ----------
  await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()
  await page.locator('.leads-table tbody tr').first().click()
  await page.locator('.activity-tabs button', { hasText: 'Tasks' }).click()
  await page.getByPlaceholder('Add a task...').fill('Share floor plans')
  const leadDate = page.locator('.inline-add').getByRole('button', { name: /Pick a due date|Due date/ })
  await leadDate.click()
  await page.getByRole('dialog', { name: 'Choose due date' }).getByRole('button', { name: 'Tomorrow' }).click()
  const leadTime = page.locator('.inline-add').getByRole('combobox', { name: 'Due time' })
  await leadTime.fill('4pm')
  await leadTime.press('Enter')
  await page.screenshot({ path: `${OUT}/due-lead-tab.png` })
  await page.locator('.inline-add').getByRole('button', { name: /Add/ }).click()
  await page.waitForTimeout(400)
  const leadTask = page.locator('.detail-task', { hasText: 'Share floor plans' })
  check('lead tab task saved with "Tomorrow, 4:00 PM"', (await leadTask.count()) > 0 && ((await leadTask.textContent()) || '').includes('Tomorrow, 4:00 PM'), (await leadTask.first().textContent())?.trim())
  await page.getByPlaceholder('Add a task...').fill('No date')
  await page.locator('.inline-add').getByRole('button', { name: /Add/ }).click()
  check('lead tab requires a due date', (await page.getByText('Pick a due date.').count()) > 0)

  // ---------- Dark theme screenshot ----------
  await page.evaluate(() => (document.documentElement.dataset.desktopTheme = 'dark'))
  await page.locator('.sidebar nav button', { hasText: 'Tasks' }).click()
  await page.getByRole('button', { name: /Add task/ }).first().click()
  await page.locator('.task-editor').getByRole('button', { name: /Due date/ }).click()
  await page.screenshot({ path: `${OUT}/due-dark.png` })
  await ctx.close()

  // ---------- Mobile: Add task sheet ----------
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const m = await mctx.newPage()
  watch(m)
  await m.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await m.getByRole('button', { name: /^Agent/ }).click()
  await m.waitForTimeout(1200)
  await m.locator('.m-bottom-nav button').nth(2).click() // centre "+" button
  await m.waitForTimeout(400)
  await m.getByRole('button', { name: /Add task/ }).first().click()
  await m.waitForTimeout(400)
  const sheetForm = m.locator('.m-simple-form')
  await sheetForm.getByPlaceholder('What needs to be done?').fill('Mobile follow-up call')
  await sheetForm.getByRole('button', { name: /Due date/ }).click()
  const mcal = m.getByRole('dialog', { name: 'Choose due date' })
  await mcal.waitFor()
  const mbox = await mcal.boundingBox()
  check('mobile calendar fits the screen', mbox && mbox.x >= 0 && mbox.x + mbox.width <= 390, JSON.stringify(mbox))
  await m.screenshot({ path: `${OUT}/due-mobile-calendar.png` })
  await mcal.getByRole('button', { name: 'Tomorrow' }).click()
  const mtime = sheetForm.getByRole('combobox', { name: 'Due time' })
  await mtime.fill('11:00 AM')
  await mtime.press('Enter')
  check('mobile: typed time kept', (await mtime.inputValue()) === '11:00 AM', await mtime.inputValue())
  await m.screenshot({ path: `${OUT}/due-mobile-sheet.png` })
  await sheetForm.getByRole('button', { name: 'Save' }).click()
  await m.waitForTimeout(500)
  await m.locator('.m-bottom-nav button', { hasText: 'Home' }).click()
  const menuTasks = m.getByRole('button', { name: /Tasks|My tasks/ })
  // go to tasks page via More menu if not in bottom nav
  await m.evaluate(() => window.scrollTo(0, 0))
  const mobileTaskText = await m.evaluate(() => document.body.innerText)
  check('mobile sheet closed after save', (await m.locator('.m-simple-form').count()) === 0)
  await mctx.close()

  check('no browser errors', errors.length === 0, errors.slice(0, 4).join(' | '))
  await browser.close()
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
})().catch((e) => {
  console.error('TEST CRASH:', e.message.split('\n').slice(0, 8).join('\n'))
  process.exit(2)
})
