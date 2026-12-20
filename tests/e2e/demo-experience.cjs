// The experience round in the browser-only demo: text size, @mentions and the
// voice button in the note box, "Move all overdue to tomorrow", the brochure and
// calculator, the admin's Follow-ups and System health, and on the phone the
// pull-to-refresh, "Updated" line and the same note box. (Push, email and real
// devices need a server: live-experience.cjs.)
const fs = require('fs')
const { BASE, OUTPUT_DIR, launchBrowser } = require('./lib.cjs')
const OUT = OUTPUT_DIR
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

const login = async (page, role, theme = 'Light') => {
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.evaluate((value) => {
    localStorage.setItem('svish-desktop-theme', value)
    localStorage.setItem('svish-theme', value)
    localStorage.removeItem('svish-text-size')
  }, theme)
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.getByRole('button', { name: new RegExp(`^${role}`) }).click()
}
const px = (value) => Number.parseFloat(value)

;(async () => {
  const browser = await launchBrowser()
  const errors = []
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()))
  }

  // ============================ DESKTOP (admin) ============================
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  const page = await ctx.newPage()
  watch(page)
  await login(page, 'Admin')
  await page.waitForSelector('.sidebar')
  const nav = (name) => page.locator('.sidebar nav').getByRole('button', { name }).click()

  // --- Text size ---
  await nav('Settings')
  const headingSize = async () => px(await page.locator('.settings-head h2').evaluate((el) => getComputedStyle(el).fontSize))
  const before = await headingSize()
  const slider = page.getByRole('slider', { name: 'Text size' })
  await slider.waitFor()
  check('settings: a text size slider from 90% to 150%', (await slider.getAttribute('min')) === '90' && (await slider.getAttribute('max')) === '150')
  await slider.fill('130')
  await page.waitForTimeout(200)
  const after = await headingSize()
  check('text size: 130% makes text 1.3× bigger', Math.abs(after / before - 1.3) < 0.02, `${before}px → ${after}px`)
  check('text size: shows the exact size', (await page.locator('.text-size-setting output').innerText()).includes('130%'))
  const sidebarWidth = await page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)
  await page.screenshot({ path: `${OUT}/text-size-130-desktop.png` })
  await page.reload({ waitUntil: 'networkidle' })
  const kept = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--text-scale').trim())
  check('text size: kept on this device after reloading (before the app starts)', kept === '1.3', kept)
  await page.getByRole('button', { name: /^Admin/ }).click()
  await page.waitForSelector('.sidebar')
  check('text size: the layout keeps its shape (sidebar width unchanged)', Math.abs((await page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)) - sidebarWidth) < 2)
  await nav('Settings')
  await page.getByRole('button', { name: 'Larger text' }).click()
  check('text size: the A+ button steps by 5%', (await page.locator('.text-size-setting output').innerText()).includes('135%'))
  await page.getByRole('button', { name: 'Reset to 100%' }).click()
  check('text size: reset to 100%', (await page.evaluate(() => localStorage.getItem('svish-text-size'))) === null)

  // --- Admin: Follow-ups and System health ---
  const tabs = await page.locator('.settings-nav').innerText()
  check('settings: Follow-ups and System health tabs for the admin', tabs.includes('Follow-ups') && tabs.includes('System health'))
  await page.getByRole('radio', { name: 'Follow-ups' }).click()
  const followUps = page.getByRole('region', { name: 'Automatic follow-ups' })
  await followUps.waitFor()
  const days = await followUps.locator('input[type="number"]').evaluateAll((inputs) => inputs.map((input) => input.value))
  check('follow-ups: day 2, 7 and 30 by default', days.join(',') === '2,7,30', days.join(','))
  await followUps.getByLabel('Step 2 action').selectOption('email')
  check('follow-ups: an email step picks a template', (await followUps.getByLabel('Step 2 email template').inputValue()) === 'email-follow-up')
  check('follow-ups: says email steps remind until email is set up', (await followUps.innerText()).includes('remind the agent instead'))
  await followUps.getByRole('button', { name: 'Save follow-ups' }).click()
  await followUps.getByText('Automatic follow-ups saved.').waitFor({ timeout: 5000 }).catch(() => {})
  check('follow-ups: saved', (await followUps.getByText('Automatic follow-ups saved.').count()) === 1)
  await followUps.screenshot({ path: `${OUT}/follow-up-settings.png` })
  await page.getByRole('radio', { name: 'System health' }).click()
  const health = page.getByRole('region', { name: 'System health' })
  await health.getByText('Demo login').waitFor()
  check('system health: the demo explains there is no server to check', (await health.innerText()).includes('no server to check'))

  // --- Lead: note box with @mentions and the voice button ---
  await nav('Leads')
  const row = page.locator('.leads-table tbody tr').first()
  await row.waitFor()
  await row.click()
  const note = page.getByRole('combobox', { name: 'Notes' })
  await note.waitFor()
  check('note box: invites @mentions in its placeholder', ((await note.getAttribute('placeholder')) || '').includes('Type @ to mention a colleague'))
  await note.click()
  await note.pressSequentially('Please call @')
  const list = page.getByRole('listbox', { name: 'Mention a colleague' })
  await list.waitFor({ timeout: 3000 }).catch(() => {})
  const options = await list.getByRole('option').allInnerTexts().catch(() => [])
  check('note box: "@" lists colleagues who can open the lead', options.length > 0, options.join(' | '))
  await page.screenshot({ path: `${OUT}/mention-suggestions.png`, clip: { x: 260, y: 300, width: 1100, height: 520 } })
  const firstName = options[0] ? options[0].replace(/^@/, '').split('\n')[0].trim() : ''
  await note.press('ArrowDown')
  await note.press('ArrowUp')
  await note.press('Enter')
  const value = await note.inputValue()
  check('note box: Enter puts in the full name', firstName && value === `Please call @${firstName} `, value)
  const mic = page.getByRole('button', { name: 'Speak the note (typed on this device)' })
  check('note box: a microphone button', await mic.isVisible())
  await mic.click()
  const voiceStatus = await page.locator('.note-input__status').innerText().catch(() => '')
  check('voice: where the device can’t type speech itself, it says to use the keyboard microphone', /keyboard/.test(voiceStatus) || /Listening/.test(voiceStatus), voiceStatus)
  await note.pressSequentially('today.')
  await page.getByRole('button', { name: 'Add activity' }).click()
  await page.locator('.timeline mark.note-mention').first().waitFor({ timeout: 5000 }).catch(() => {})
  check('timeline: the mention is highlighted', (await page.locator('.timeline mark.note-mention').first().innerText().catch(() => '')) === `@${firstName}`)

  // --- Property: brochure and calculator ---
  await page.locator('.back-btn').click()
  await nav('Properties')
  await page.locator('.ui-scope button').filter({ hasText: /AED|Studio|BR/ }).first().click().catch(() => {})
  const propertyDialog = page.getByRole('dialog').last()
  await propertyDialog.getByRole('button', { name: 'Brochure' }).waitFor({ timeout: 5000 }).catch(() => {})
  if (!(await propertyDialog.getByRole('button', { name: 'Brochure' }).count())) {
    // Property cards differ: open the first one by its title.
    await page.locator('[data-property], .property-card, article').first().click()
  }
  const detail = page.getByRole('dialog').last()
  await detail.getByRole('button', { name: 'Brochure' }).click()
  const brochure = page.getByRole('dialog', { name: /^Brochure/ })
  await brochure.getByRole('button', { name: 'Download PDF' }).waitFor({ timeout: 20000 })
  const [download] = await Promise.all([page.waitForEvent('download'), brochure.getByRole('button', { name: 'Download PDF' }).click()])
  const file = await download.path()
  const bytes = fs.readFileSync(file)
  const text = bytes.toString('latin1')
  check('brochure: downloads a PDF', text.startsWith('%PDF-1.4') && download.suggestedFilename().startsWith('svish-realty-'), download.suggestedFilename())
  check('brochure: one page with the logo and photos as JPEG images', text.includes('/Count 1') && /\/Subtype \/Image/.test(text))
  check('brochure: presented by the agent', text.includes('Presented by'))
  fs.copyFileSync(file, `${OUT}/brochure-sample.pdf`)
  await detail.getByRole('button', { name: 'Calculator' }).click()
  const calculator = page.getByRole('dialog', { name: /^Calculator/ })
  await calculator.waitFor()
  await calculator.getByRole('tab', { name: 'Mortgage' }).click()
  const monthly = await calculator.locator('.calc-result > div').first().innerText()
  check('calculator: a monthly payment', /Monthly payment\s+AED [\d,]+/.test(monthly), monthly.replace(/\n/g, ' '))
  check('calculator: fees listed', (await calculator.locator('.calc-table').first().innerText()).includes('DLD transfer fee (4%)'))
  await calculator.screenshot({ path: `${OUT}/calculator-mortgage.png` })
  await calculator.getByRole('tab', { name: 'Payment plan' }).click()
  check('calculator: a payment plan that adds up', (await calculator.locator('.calc-table .is-total').innerText()).includes('100%'))
  await calculator.screenshot({ path: `${OUT}/calculator-plan.png` })
  await calculator.locator('footer').getByRole('button', { name: 'Close' }).click()
  await page.keyboard.press('Escape')

  // --- Deal: calculator ---
  await nav('Deals')
  // A sale (not a rental): its button shows "Price".
  await page.locator('button', { hasText: /Price .*Commission/ }).first().click()
  const dealDialog = page.getByRole('dialog').last()
  await dealDialog.getByRole('button', { name: 'Calculator' }).click()
  const dealCalc = page.getByRole('dialog', { name: /^Calculator/ })
  check('deal: a Calculator with the deal’s price', /AED|\d/.test(await dealCalc.getByLabel('Price (AED)').inputValue()))
  await dealCalc.locator('footer').getByRole('button', { name: 'Close' }).click()
  await dealDialog.locator('footer').getByRole('button', { name: 'Close', exact: true }).click()
  await ctx.close()

  // ============================ DESKTOP (agent) ============================
  const agentCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const agent = await agentCtx.newPage()
  watch(agent)
  await login(agent, 'Agent')
  await agent.waitForSelector('.sidebar')
  await agent.locator('.sidebar nav').getByRole('button', { name: 'Tasks' }).click()
  await agent.locator('.task-group').first().waitFor()
  const move = agent.getByRole('button', { name: /^Move .* to tomorrow$/ })
  if (await move.count()) {
    const overdueBefore = Number(await agent.locator('.task-group').first().locator('.task-group-head span').first().innerText())
    await move.click()
    await agent.locator('.desktop-toast').waitFor()
    check('tasks: "Move … to tomorrow" moves the agent’s overdue items', /moved to tomorrow/.test(await agent.locator('.desktop-toast').innerText()))
    const overdueAfter = Number(await agent.locator('.task-group').first().locator('.task-group-head span').first().innerText())
    check('tasks: the Overdue list empties', overdueAfter === 0 && overdueBefore > 0, `${overdueBefore} → ${overdueAfter}`)
    check('tasks: the button goes once nothing is overdue', (await move.count()) === 0)
  } else check('tasks: the agent has overdue tasks to move in the demo', false)
  check('settings: no Follow-ups or System health for agents', !(await agent.locator('.sidebar nav').innerText()).includes('System health'))
  await agentCtx.close()

  // ============================ PHONE (agent, light and dark) ============================
  for (const theme of ['Light', 'Dark']) {
    const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
    const phone = await phoneCtx.newPage()
    watch(phone)
    await login(phone, 'Agent', theme)
    await phone.waitForSelector('.m-bottom-nav')
    const updated = await phone.locator('.m-updated').innerText()
    check(`phone ${theme}: the "Updated" line (demo: sample data)`, updated.includes('Sample data on this device'), updated)
    // Pull down from the top.
    const pulled = await phone.evaluate(async () => {
      const at = (y) => new Touch({ identifier: 1, target: document.body, clientX: 200, clientY: y })
      const fire = (type, touches) => document.body.dispatchEvent(new TouchEvent(type, { touches, bubbles: true }))
      window.scrollTo(0, 0)
      fire('touchstart', [at(120)])
      fire('touchmove', [at(320)])
      // The bar grows with a short animation: wait for it (up to a second).
      const ptr = document.querySelector('.m-ptr')
      let height = 0
      for (let i = 0; i < 20 && height < 64; i++) {
        await new Promise((resolve) => setTimeout(resolve, 50))
        height = ptr ? ptr.getBoundingClientRect().height : 0
      }
      const label = ptr ? ptr.textContent : ''
      fire('touchend', [])
      return { height, label }
    })
    check(`phone ${theme}: pulling down shows "Release to refresh"`, pulled.height >= 64 && /Release to refresh/.test(pulled.label), JSON.stringify(pulled))
    const overscroll = await phone.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY)
    check(`phone ${theme}: the browser’s own pull-to-reload is off`, overscroll === 'contain', overscroll)
    const dayMove = phone.locator('.m-day-move')
    if (theme === 'Light') {
      check('phone: My day offers "Move … to tomorrow" under Overdue', (await dayMove.count()) === 1)
      await phone.locator('#my-day').screenshot({ path: `${OUT}/my-day-move.png` })
    }
    // Quick note with @mention and voice.
    await phone.getByRole('button', { name: 'Quick actions' }).click()
    await phone.getByRole('button', { name: /Add note/ }).click()
    const sheet = phone.getByRole('dialog').last()
    const select = sheet.locator('select').first()
    const leadValue = await select.locator('option').nth(1).getAttribute('value')
    await select.selectOption(leadValue)
    const box = sheet.getByRole('combobox', { name: 'Note' })
    await box.click()
    await box.pressSequentially('@')
    const phoneOptions = await phone.getByRole('listbox', { name: 'Mention a colleague' }).getByRole('option').count().catch(() => 0)
    check(`phone ${theme}: the note sheet suggests colleagues after "@"`, phoneOptions > 0, String(phoneOptions))
    check(`phone ${theme}: the note sheet has the microphone`, await sheet.getByRole('button', { name: 'Speak the note (typed on this device)' }).isVisible())
    await phone.screenshot({ path: `${OUT}/phone-note-mention-${theme.toLowerCase()}.png` })
    await sheet.getByRole('button', { name: 'Close' }).first().click()
    // Settings: text size.
    await phone.getByRole('button', { name: 'More' }).click()
    await phone.getByRole('button', { name: 'Settings' }).click()
    const phoneSlider = phone.getByRole('slider', { name: 'Text size' })
    await phoneSlider.waitFor()
    await phoneSlider.fill('150')
    await phone.waitForTimeout(200)
    await phone.screenshot({ path: `${OUT}/phone-text-150-${theme.toLowerCase()}.png`, fullPage: false })
    const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    check(`phone ${theme}: at 150% nothing spills sideways`, overflow <= 1, `${overflow}px`)
    await phone.getByRole('button', { name: 'Home' }).click()
    await phone.screenshot({ path: `${OUT}/phone-home-150-${theme.toLowerCase()}.png`, fullPage: false })
    const homeOverflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    check(`phone ${theme}: home at 150% fits the screen`, homeOverflow <= 1, `${homeOverflow}px`)
    await phoneCtx.close()
  }

  // ============================ PHONE (admin) ============================
  const adminPhoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const adminPhone = await adminPhoneCtx.newPage()
  watch(adminPhone)
  await login(adminPhone, 'Admin')
  await adminPhone.waitForSelector('.m-bottom-nav')
  await adminPhone.getByRole('button', { name: 'More' }).click()
  check('phone admin: More lists Automatic follow-ups and System health', (await adminPhone.getByRole('button', { name: /Automatic follow-ups/ }).count()) === 1 && (await adminPhone.getByRole('button', { name: /System health/ }).count()) === 1)
  await adminPhone.getByRole('button', { name: /System health/ }).click()
  await adminPhone.getByText('Demo login').waitFor()
  check('phone admin: System health opens', true)
  // Deals has wide commission tables: they scroll in their own box, the page never slides sideways.
  await adminPhone.getByRole('button', { name: 'Back' }).click()
  await adminPhone.locator('.m-more-page').getByRole('button', { name: 'Deals' }).click()
  await adminPhone.getByRole('button', { name: 'Export for accountant' }).waitFor()
  const sideways = await adminPhone.evaluate(() => {
    window.scrollBy(120, 0)
    const html = getComputedStyle(document.documentElement)
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      scrollX: window.scrollX,
      bounce: html.overscrollBehaviorX,
      clip: getComputedStyle(document.querySelector('.mobile-app')).overflowX,
    }
  })
  check(
    'phone admin: Deals page cannot be dragged sideways',
    sideways.overflow <= 1 && sideways.scrollX === 0 && sideways.bounce === 'none' && sideways.clip === 'clip',
    JSON.stringify(sideways),
  )
  await adminPhoneCtx.close()

  await browser.close()
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
  const failed = results.filter((item) => !item.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  process.exit(failed.length ? 1 : 0)
})().catch((error) => {
  console.error(error)
  process.exit(1)
})
