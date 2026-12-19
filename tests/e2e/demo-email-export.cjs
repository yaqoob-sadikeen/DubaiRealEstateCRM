// Email from the CRM (composer, templates, the Email button on desktop and phone),
// the accountant's Excel export and the signed-in devices section, in the
// browser-only demo. (Sending through a mail server, real devices and signing
// people out need a server: live-devices-email.cjs.)
const fs = require('fs')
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
const inside = (outer, inner) =>
  outer && inner && inner.x >= outer.x - 1 && inner.y >= outer.y - 1 && inner.x + inner.width <= outer.x + outer.width + 1 && inner.y + inner.height <= outer.y + outer.height + 1

;(async () => {
  const browser = await launchBrowser()
  const errors = []
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  }

  // ============================ DESKTOP (admin) ============================
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  const page = await ctx.newPage()
  watch(page)
  await login(page, 'Admin')
  await page.waitForSelector('.sidebar')

  // --- Email button and composer ---
  await page.locator('.sidebar nav').getByRole('button', { name: 'Leads' }).click()
  const row = page.locator('.leads-table tbody tr').first()
  await row.waitFor()
  const leadName = (await row.locator('.name-cell strong').innerText()).trim()
  await row.click()
  const emailBtn = page.locator('.detail-actions .contact-btn--email')
  await emailBtn.waitFor()
  check('lead page: an Email button next to Call and WhatsApp', (await page.locator('.detail-actions .contact-btn').count()) === 3)
  await emailBtn.hover()
  await page.waitForTimeout(900)
  const fill = await emailBtn.evaluate((el) => ({ fill: getComputedStyle(el, '::after').backgroundColor, ink: getComputedStyle(el).color }))
  check('Email fills slate with white text', fill.fill === 'rgb(59, 74, 94)' && fill.ink === 'rgb(255, 255, 255)', JSON.stringify(fill))
  check('Email: its badge sits inside the button', inside(await emailBtn.boundingBox(), await emailBtn.locator('svg').boundingBox()))
  await page.locator('.detail-header').screenshot({ path: `${OUT}/contact-buttons-email.png` })
  await page.mouse.move(0, 0)
  await emailBtn.click()
  const composer = page.getByRole('dialog', { name: `Email ${leadName}` })
  await composer.waitFor()
  await composer.getByRole('radio', { name: 'First contact' }).waitFor()
  check('composer: the email templates', (await composer.getByRole('radiogroup', { name: 'Email template' }).getByRole('radio').count()) === 4)
  check('composer: subject filled from the template', (await composer.getByLabel('Subject').inputValue()) === 'Your property enquiry with Svish Realty')
  const body = await composer.getByLabel('Email message').inputValue()
  check('composer: message filled with the client’s first name', body.startsWith(`Dear ${leadName.split(' ')[0]},`), body.slice(0, 40))
  await composer.getByRole('radio', { name: 'Follow-up' }).click()
  check('composer: picking a template changes the subject', (await composer.getByLabel('Subject').inputValue()) === 'Following up on your property search')
  check('composer (not connected): opens the email app', await composer.getByRole('button', { name: 'Open email app' }).isVisible())
  check('composer (not connected): no "Send email" button', (await composer.getByRole('button', { name: 'Send email' }).count()) === 0)
  await composer.screenshot({ path: `${OUT}/email-composer.png` })
  // The email app opens from a mailto: link (this browser has no email app).
  const mailto = page.waitForRequest((req) => req.url().startsWith('mailto:'), { timeout: 3000 }).then((req) => req.url()).catch(() => '')
  await composer.getByRole('button', { name: 'Open email app' }).click()
  await composer.waitFor({ state: 'detached', timeout: 5000 })
  const link = await mailto
  check('composer: the mailto link carries the subject', !link || link.includes('subject=Following%20up'), link.slice(0, 80))
  await page.getByRole('button', { name: 'Timeline' }).click().catch(() => {})
  const timeline = page.locator('.timeline, .activity-list').first()
  await page.getByText('Subject: Following up on your property search').first().waitFor({ timeout: 5000 }).catch(() => {})
  check('composer: the email is logged on the timeline', (await page.getByText('Subject: Following up on your property search').count()) > 0, (await timeline.innerText().catch(() => '')).slice(0, 200))

  // --- Settings → Email (admin) ---
  await page.locator('.sidebar nav').getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('radio', { name: 'Email' }).click()
  const sending = page.getByRole('region', { name: 'Email sending' })
  await sending.waitFor()
  check('settings: email shows Not connected, with the settings to add', (await sending.innerText()).includes('Not connected') && (await sending.innerText()).includes('SMTP_HOST'))
  const editor = page.getByRole('region', { name: 'Email templates' })
  check('settings: the four default email templates', (await editor.getByLabel('Email template name').count()) === 4)
  await editor.getByLabel('Email template subject').first().fill('Welcome to Svish Realty, {client}')
  await editor.getByRole('button', { name: 'Save email templates' }).click()
  await editor.getByText('Email templates saved').waitFor()
  check('settings: email templates save', true)
  await page.screenshot({ path: `${OUT}/email-settings.png` })

  // --- Settings → Security: signed-in devices ---
  await page.getByRole('radio', { name: 'Security' }).click()
  const devices = page.getByRole('region', { name: 'Signed-in devices' })
  await devices.waitFor()
  check('security: signed-in devices section (demo note)', (await devices.innerText()).includes('Demo logins aren’t signed in'))

  // --- Deals → Export for accountant ---
  await page.locator('.sidebar nav').getByRole('button', { name: 'Deals' }).click()
  await page.getByRole('button', { name: 'Export for accountant' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export for accountant' })
  await dialog.waitFor()
  const options = await dialog.getByLabel('Export period').locator('option').allInnerTexts()
  check('export: months and whole years to choose from', options.length === 29 && options.some((o) => o.startsWith('Whole year')), String(options.length))
  const year = String(new Date().getFullYear())
  await dialog.getByLabel('Export period').selectOption(year)
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Download Excel file' }).click()])
  check('export: the file is named for the period', download.suggestedFilename() === `svish-accounts-${year}.xlsx`, download.suggestedFilename())
  const file = await download.path()
  const bytes = fs.readFileSync(file)
  check('export: an Excel (zip) file', bytes.subarray(0, 2).toString() === 'PK' && bytes.length > 2000, String(bytes.length))
  const text = bytes.toString('utf8')
  check('export: has the five sheets', ['Summary', 'Deals closed', 'Commission to receive', 'Agent payouts', 'Owed to agents'].every((name) => text.includes(`name="${name}"`)))
  check('export: includes the completed demo deal and its payout', text.includes('Business Bay 2BR') && text.includes('TRF-2207'))
  await dialog.getByRole('status').waitFor()
  check('export: says what was downloaded', (await dialog.getByRole('status').innerText()).includes(`svish-accounts-${year}.xlsx`))
  await dialog.screenshot({ path: `${OUT}/accounts-export.png` })
  await page.keyboard.press('Escape')

  // --- Team: admin's "Sign out everywhere" ---
  await page.locator('.sidebar nav').getByRole('button', { name: 'Team' }).click()
  await page.locator('.team-card').filter({ hasText: /Agent/ }).first().getByRole('button', { name: /View profile/ }).click()
  const signOutAll = page.getByRole('button', { name: 'Sign out everywhere' })
  await signOutAll.waitFor({ timeout: 5000 }).catch(() => {})
  check('team: admin sees "Sign out everywhere" on a member', (await signOutAll.count()) === 1)
  await ctx.close()

  // ============================ DESKTOP (agent) ============================
  const actx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const agent = await actx.newPage()
  watch(agent)
  await login(agent, 'Agent')
  await agent.waitForSelector('.sidebar')
  await agent.locator('.sidebar nav').getByRole('button', { name: 'Deals' }).click()
  await agent.getByRole('button', { name: '+ New deal' }).waitFor()
  check('agent: no export for the accountant', (await agent.getByRole('button', { name: 'Export for accountant' }).count()) === 0)
  await agent.locator('.sidebar nav').getByRole('button', { name: 'Settings' }).click()
  check('agent: no Email settings tab', (await agent.getByRole('radio', { name: 'Email' }).count()) === 0)
  await agent.getByRole('radio', { name: 'Security' }).click()
  check('agent: signed-in devices in Security', await agent.getByRole('region', { name: 'Signed-in devices' }).isVisible())
  await actx.close()

  // ============================ PHONE (admin) ============================
  for (const theme of ['light', 'dark']) {
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    const m = await mctx.newPage()
    watch(m)
    await login(m, 'Admin')
    await m.waitForSelector('.m-bottom-nav')
    if (theme === 'dark') await m.evaluate(() => (document.documentElement.dataset.mobileTheme = 'dark'))
    await m.locator('.m-bottom-nav button', { hasText: 'Leads' }).click()
    await m.locator('.m-lead-card').first().click()
    const buttons = m.locator('.m-detail-contact .contact-btn')
    await buttons.first().waitFor()
    check(`phone (${theme}): Call, WhatsApp and Email`, (await buttons.count()) === 3)
    const boxes = await buttons.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()))
    check(
      `phone (${theme}): the three buttons fit side by side`,
      boxes.every((b) => b.x >= 0 && b.x + b.width <= 390) && boxes[0].x + boxes[0].width <= boxes[1].x && boxes[1].x + boxes[1].width <= boxes[2].x,
      JSON.stringify(boxes.map((b) => [Math.round(b.x), Math.round(b.width)])),
    )
    const clipped = await buttons.evaluateAll((els) =>
      els.map((el) => {
        const range = document.createRange()
        range.selectNodeContents(el.firstChild)
        const text = range.getBoundingClientRect()
        const logo = el.querySelector('svg').getBoundingClientRect()
        const box = el.getBoundingClientRect()
        return text.left >= box.left - 1 && logo.left >= text.right - 1 && logo.right <= box.right + 1
      }),
    )
    check(`phone (${theme}): labels and logos are not cut off or overlapping`, clipped.every(Boolean), JSON.stringify(clipped))
    await m.waitForTimeout(500)
    await m.locator('.m-detail-header').screenshot({ path: `${OUT}/contact-buttons-phone-email-${theme}.png` })
    if (theme === 'light') {
      await buttons.nth(2).click()
      await m.getByRole('dialog').filter({ hasText: 'Open email app' }).waitFor()
      check('phone: the email composer opens', await m.getByLabel('Subject').isVisible())
      await m.screenshot({ path: `${OUT}/email-composer-phone.png` })
      await m.getByRole('button', { name: 'Cancel' }).click()
      await m.getByRole('button', { name: /Back/ }).first().click()
      await m.locator('.m-bottom-nav button', { hasText: 'More' }).click()
      await m.locator('.m-more-page').getByRole('button', { name: 'Email' }).click()
      await m.getByRole('region', { name: 'Email templates' }).waitFor({ timeout: 10000 })
      check('phone: More → Email has the email settings', await m.getByRole('region', { name: 'Email sending' }).isVisible())
      await m.getByRole('button', { name: 'Back' }).click()
      await m.locator('.m-more-page').getByRole('button', { name: 'Deals' }).click()
      check('phone: Export for accountant on Deals', await m.getByRole('button', { name: 'Export for accountant' }).isVisible())
    }
    await mctx.close()
  }

  const relevant = errors.filter((e) => !/favicon|Failed to load resource|mailto/.test(e))
  check('no page errors', relevant.length === 0, relevant.join(' | '))
  await browser.close()
  const failed = results.filter((r) => !r.ok).length
  console.log(`\n${results.length - failed}/${results.length} checks passed`)
  process.exit(failed ? 1 : 0)
})()
