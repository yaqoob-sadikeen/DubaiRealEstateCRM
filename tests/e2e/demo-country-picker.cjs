const { BASE, OUTPUT_DIR, launchBrowser, assertLocalDatabase } = require('./lib.cjs')
const OUT = OUTPUT_DIR
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

;(async () => {
  const browser = await launchBrowser()
  const errors = []
  const watch = (p) => {
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  }

  // ================= Desktop =================
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  watch(page)
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.evaluate(() => localStorage.setItem('svish-desktop-theme', 'Light'))
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.getByRole('button', { name: /^Manager/ }).click()
  await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()

  const drawer = page.locator('.drawer')
  const codeBtn = drawer.getByRole('button', { name: /^Country code:/ })
  const resBtn = drawer.getByRole('button', { name: /^Country of residence:/ })
  const panel = page.locator('.country-panel')
  const search = panel.getByRole('combobox')
  const openNew = async () => {
    await page.getByRole('button', { name: /Add lead/ }).first().click()
    await drawer.waitFor()
  }

  await openNew()
  check('code field shows just the code (+971)', (await codeBtn.innerText()).trim() === '+971')
  check('residence field shows UAE', (await resBtn.innerText()).trim() === 'UAE')
  check('old quick-pick buttons removed', (await drawer.locator('.shortcuts').count()) === 0)
  check('no native country <select> left', (await drawer.locator('.phone-input select').count()) === 0)

  await codeBtn.click()
  await panel.waitFor()
  const box = await panel.boundingBox()
  check('panel is compact (≤ 360px tall)', box.height <= 360, `${Math.round(box.height)}px`)
  check('panel fully on screen', box.x >= 0 && box.y >= 0 && box.x + box.width <= 1440 && box.y + box.height <= 900)
  check('search box is focused', await search.evaluate((el) => el === document.activeElement))
  const groups = await panel.locator('.country-group').allTextContents()
  const popular = await panel.locator('[role=group][aria-label=Popular] [role=option] span').allTextContents()
  check('"Popular" section first, then "All countries"', groups[0] === 'Popular' && groups[1] === 'All countries')
  check('popular list', popular.join(',') === 'UAE,India,Pakistan,Sri Lanka,United Kingdom,Russia,Saudi Arabia', popular.join(', '))
  check('current country marked selected', (await panel.locator('[aria-selected=true] span').first().textContent()) === 'UAE')
  await page.screenshot({ path: `${OUT}/picker-desktop.png`, clip: { x: 1440 - 560, y: 0, width: 560, height: 620 } })

  await search.fill('united')
  const res = await panel.locator('[role=option] span').allTextContents()
  check('search "united" filters to UK & US', res.join(',') === 'United Kingdom,United States', res.join(', '))
  await search.fill('+44')
  check('search "+44" finds United Kingdom', (await panel.locator('[role=option] span').first().textContent()) === 'United Kingdom')
  await search.press('Enter')
  check('Enter picks it and closes', (await panel.count()) === 0 && (await codeBtn.innerText()).trim() === '+44')
  check('residence follows → United Kingdom', (await resBtn.innerText()).trim() === 'United Kingdom')

  await codeBtn.click()
  await search.fill('zzz')
  check('no-match message', (await panel.getByText(/No countries match/).count()) === 1)
  await search.fill('')
  await search.press('Escape')
  check('Escape closes the panel only', (await panel.count()) === 0 && (await drawer.count()) === 1)
  check('focus returns to the field', await codeBtn.evaluate((el) => el === document.activeElement))

  // Keyboard: arrows from the selected country
  await codeBtn.click()
  await search.fill('')
  await search.press('ArrowDown')
  await search.press('Enter')
  check('arrow keys + Enter choose a country', (await codeBtn.innerText()).trim() !== '+44', (await codeBtn.innerText()).trim())

  // Click outside closes
  await codeBtn.click()
  await page.mouse.click(1100, 860)
  check('clicking outside closes the panel', (await panel.count()) === 0)

  // Shared code +1 via search by name
  await codeBtn.click()
  await search.fill('canada')
  await panel.getByRole('option', { name: /Canada/ }).click()
  check('Canada → +1 and residence Canada', (await codeBtn.innerText()).trim() === '+1' && (await resBtn.innerText()).trim() === 'Canada')
  await drawer.locator('.drawer-head button').click()

  // Residence first → code follows
  await openNew()
  await resBtn.click()
  await search.fill('germ')
  await search.press('Enter')
  check('residence Germany → code +49', (await resBtn.innerText()).trim() === 'Germany' && (await codeBtn.innerText()).trim() === '+49')

  // Save a lead
  await codeBtn.click()
  await search.fill('pakistan')
  await search.press('Enter')
  await drawer.getByPlaceholder('e.g. Priya Sharma').fill('Picker Test')
  await drawer.getByPlaceholder('Phone number').fill('300 1234567')
  await drawer.locator('.field', { hasText: 'Budget max' }).locator('input').fill('1800000')
  await drawer.getByRole('button', { name: 'Add lead' }).last().click()
  await page.waitForTimeout(600)
  const row = page.locator('.leads-table tbody tr', { hasText: 'Picker Test' })
  check('lead saved with +92 number', (await row.count()) === 1 && (await row.textContent()).includes('+92 300 1234567'))
  await row.click()
  const savedRes = await page.locator('.info-item', { hasText: 'Country of residence' }).locator('strong').textContent()
  check('residence saved as Germany (chosen first)', savedRes === 'Germany', savedRes)

  // Edit existing +91 lead
  await page.getByRole('button', { name: /Back to leads/ }).click()
  await page.locator('.leads-table tbody tr', { hasText: '+91' }).first().click()
  const res91 = await page.locator('.info-item', { hasText: 'Country of residence' }).locator('strong').textContent()
  await page.locator('.info-card', { hasText: 'Contact information' }).locator('.icon-btn').click()
  check('editing shows saved +91 and residence', (await codeBtn.innerText()).trim() === '+91' && (await resBtn.innerText()).trim() === res91)

  // Dark mode
  await drawer.locator('.drawer-head button').click()
  await page.locator('.topbar-actions label').first().click()
  await page.getByRole('button', { name: /Back to leads/ }).click()
  await openNew()
  await codeBtn.click()
  const dark = await page.evaluate(() => ({
    trigger: getComputedStyle(document.querySelector('.country-trigger')).backgroundColor,
    panel: getComputedStyle(document.querySelector('.country-panel')).backgroundColor,
  }))
  check('dark mode: field and panel are dark', dark.trigger === 'rgb(33, 30, 32)' && dark.panel === 'rgb(21, 19, 20)', JSON.stringify(dark))
  await page.screenshot({ path: `${OUT}/picker-desktop-dark.png`, clip: { x: 1440 - 560, y: 0, width: 560, height: 620 } })
  await page.keyboard.press('Escape')
  await drawer.locator('.drawer-head button').click()
  await page.locator('.topbar-actions label').first().click()
  await ctx.close()

  // ================= Mobile =================
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const m = await mctx.newPage()
  watch(m)
  await m.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await m.getByRole('button', { name: /^Agent/ }).click()
  await m.waitForTimeout(1200)
  await m.locator('.m-bottom-nav button').nth(2).click()
  await m.waitForTimeout(300)
  await m.getByRole('button', { name: /Add lead/ }).first().click()
  const form = m.locator('.m-quick-lead')
  await form.waitFor()
  const mCode = form.getByRole('button', { name: /^Country code:/ })
  check('mobile: code field shows +971', (await mCode.innerText()).trim() === '+971')
  check('mobile: chips removed', (await form.locator('.m-code-shortcuts').count()) === 0)
  await mCode.tap()
  const sheet = m.locator('.country-sheet')
  await sheet.waitFor()
  const sb = await sheet.boundingBox()
  check('mobile: opens as a bottom sheet', Math.round(sb.y + sb.height) === 844 && sb.width === 390 && sb.height <= 844 * 0.75 + 1, JSON.stringify(sb))
  const rowH = (await sheet.locator('[role=option]').first().boundingBox()).height
  check('mobile: touch-sized rows (≥ 44px)', rowH >= 44, `${rowH}px`)
  await m.screenshot({ path: `${OUT}/picker-mobile.png` })
  await sheet.getByRole('combobox').fill('saudi')
  await sheet.getByRole('option', { name: /Saudi Arabia/ }).tap()
  check('mobile: picked +966, sheet closed', (await mCode.innerText()).trim() === '+966' && (await sheet.count()) === 0)
  await form.getByRole('button', { name: /Add more details/ }).tap()
  const mRes = form.getByRole('button', { name: /^Country of residence:/ })
  check('mobile: residence followed → Saudi Arabia', (await mRes.innerText()).trim() === 'Saudi Arabia')
  await mRes.tap()
  await sheet.getByRole('button', { name: 'Close' }).last().tap()
  check('mobile: sheet close button works', (await sheet.count()) === 0)

  await form.getByPlaceholder('Client name').fill('Mobile Picker Test')
  await form.getByPlaceholder('Phone number').fill('50 123 4567')
  await form.getByPlaceholder('1500000').fill('1500000')
  await form.getByRole('button', { name: 'Add lead' }).tap()
  await m.waitForTimeout(800)
  await m.locator('.m-bottom-nav button', { hasText: 'Leads' }).tap()
  await m.getByText('Mobile Picker Test').first().tap()
  await m.waitForTimeout(500)
  const body = await m.evaluate(() => document.body.innerText)
  check('mobile: saved +966 number & residence', body.includes('+966 50 123 4567') && /Residence\s*\n?\s*Saudi Arabia/.test(body))

  check('no browser errors', errors.length === 0, errors.slice(0, 3).join(' | '))
  await browser.close()
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`)
})().catch((e) => {
  console.error('TEST CRASH:', e.message.split('\n').slice(0, 8).join('\n'))
  process.exit(2)
})
