// Archived leads (see them, Restore) and the Call / WhatsApp buttons on a lead's
// page, on desktop and phone, in the browser-only demo.
const { BASE, OUTPUT_DIR, launchBrowser } = require('./lib.cjs')
const OUT = OUTPUT_DIR
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

const login = async (page, role, theme = 'Light') => {
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.evaluate((t) => {
    localStorage.setItem('svish-desktop-theme', t)
    localStorage.setItem('svish-theme', 'Light')
  }, theme)
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.getByRole('button', { name: new RegExp(`^${role}`) }).click()
}

/** Colours of a contact button at rest and once the fill has risen. */
const colours = async (page, locator) => {
  const read = () =>
    locator.evaluate((el) => {
      const style = getComputedStyle(el)
      return { bg: style.backgroundColor, ink: style.color, fill: getComputedStyle(el, '::after').backgroundColor }
    })
  await page.mouse.move(0, 0)
  await page.waitForTimeout(800)
  const rest = await read()
  await locator.hover()
  await page.waitForTimeout(900)
  const hover = await read()
  const box = await locator.boundingBox()
  const logo = await locator.locator('svg').boundingBox()
  await page.mouse.move(0, 0)
  return { rest, hover, box, logo }
}

const inside = (outer, inner) =>
  inner.x >= outer.x - 1 && inner.y >= outer.y - 1 && inner.x + inner.width <= outer.x + outer.width + 1 && inner.y + inner.height <= outer.y + outer.height + 1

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
  await page.locator('.sidebar nav').getByRole('button', { name: 'Leads' }).click()
  await page.locator('.leads-table tbody tr').first().waitFor()

  // --- Archived view: empty at first ---
  await page.getByRole('button', { name: 'Archived', exact: true }).click()
  let dialog = page.getByRole('dialog', { name: 'Archived leads' })
  await dialog.getByText('No archived leads.').waitFor({ timeout: 10000 })
  check('archived: empty list says so', true)
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()

  // --- Archive a lead, find it in Archived, restore it ---
  const firstRow = page.locator('.leads-table tbody tr').first()
  const name = (await firstRow.locator('strong').first().innerText()).trim()
  await firstRow.click()

  // Call and WhatsApp buttons on the lead page (light).
  const call = page.locator('.detail-actions .contact-btn--call')
  const wa = page.locator('.detail-actions .contact-btn--whatsapp')
  check('lead page: Call is a phone link', ((await call.getAttribute('href')) || '').startsWith('tel:'))
  check('lead page: WhatsApp is a button', (await wa.evaluate((el) => el.tagName)) === 'BUTTON')
  const lightCall = await colours(page, call)
  const lightWa = await colours(page, wa)
  check('light: soft grey button with dark text', lightCall.rest.bg === 'rgb(232, 232, 232)' && lightCall.rest.ink === 'rgb(9, 9, 9)', JSON.stringify(lightCall.rest))
  check('light: Call fills burgundy with white text', lightCall.hover.fill === 'rgb(113, 19, 35)' && lightCall.hover.ink === 'rgb(255, 255, 255)', JSON.stringify(lightCall.hover))
  check('light: WhatsApp fills green-teal with white text', lightWa.hover.fill === 'rgb(0, 122, 114)' && lightWa.hover.ink === 'rgb(255, 255, 255)', JSON.stringify(lightWa.hover))
  check('the two buttons fill with different colours', lightCall.hover.fill !== lightWa.hover.fill)
  const gapAfterLabel = (locator) =>
    locator.evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el.firstChild)
      return el.querySelector('svg').getBoundingClientRect().left - range.getBoundingClientRect().right
    })
  check('desktop: each logo follows its label', (await gapAfterLabel(call)) >= -1 && (await gapAfterLabel(wa)) >= -1)
  check('Call: its badge sits inside the button', inside(lightCall.box, lightCall.logo), JSON.stringify([lightCall.box, lightCall.logo]))
  check('WhatsApp: its logo sits inside the button', inside(lightWa.box, lightWa.logo), JSON.stringify([lightWa.box, lightWa.logo]))
  await wa.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await page.waitForTimeout(900)
  check('keyboard focus fills the button too', (await wa.evaluate((el) => getComputedStyle(el).color)) === 'rgb(255, 255, 255)')
  await wa.hover()
  await page.waitForTimeout(900)
  await page.locator('.detail-header').screenshot({ path: `${OUT}/contact-buttons-light.png` })
  await page.mouse.move(0, 0)
  await wa.click()
  check('WhatsApp still opens the composer', await page.getByRole('dialog').filter({ hasText: /WhatsApp/ }).first().isVisible())
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  if (await page.getByRole('dialog').filter({ hasText: /WhatsApp/ }).count()) {
    await page.getByRole('dialog').filter({ hasText: /WhatsApp/ }).first().getByRole('button', { name: 'Close', exact: true }).click()
  }

  page.once('dialog', (d) => d.accept())
  await page.locator('.danger-zone').getByRole('button', { name: 'Archive lead' }).click()
  await page.locator('.leads-table').waitFor()
  check('archive: the lead leaves the list', (await page.locator('.leads-table tbody tr', { hasText: name }).count()) === 0)
  await page.getByRole('button', { name: 'Archived', exact: true }).click()
  dialog = page.getByRole('dialog', { name: 'Archived leads' })
  const row = dialog.locator('li', { hasText: name })
  await row.waitFor({ timeout: 10000 })
  check('archived: the lead is listed with when and by whom', /Archived .* by /.test(await row.innerText()), await row.innerText())
  await dialog.getByRole('textbox', { name: 'Search archived leads' }).fill('zzzz-nobody')
  check('archived: search filters the list', (await dialog.locator('li').count()) === 0)
  await dialog.getByRole('textbox', { name: 'Search archived leads' }).fill(name.slice(0, 4))
  await page.screenshot({ path: `${OUT}/archived-leads-desktop.png` })
  await row.getByRole('button', { name: `Restore ${name}` }).click()
  await row.waitFor({ state: 'detached', timeout: 10000 })
  check('restore: it leaves the archived list', true)
  await page.locator('.desk-notice, [role=status]', { hasText: `${name} restored` }).first().waitFor({ timeout: 5000 }).catch(() => {})
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  check('restore: the lead is back in the list', (await page.locator('.leads-table tbody tr', { hasText: name }).count()) >= 1)

  // --- Dark mode colours ---
  await page.evaluate(() => document.documentElement.setAttribute('data-desktop-theme', 'dark'))
  await page.locator('.leads-table tbody tr').first().click()
  const darkCall = await colours(page, call)
  const darkWa = await colours(page, wa)
  check('dark: dark button with light text', darkCall.rest.bg === 'rgb(36, 32, 34)' && darkCall.rest.ink === 'rgb(247, 244, 245)', JSON.stringify(darkCall.rest))
  check('dark: Call fills burgundy', darkCall.hover.fill === 'rgb(143, 26, 46)', darkCall.hover.fill)
  check('dark: WhatsApp fills green-teal', darkWa.hover.fill === 'rgb(0, 122, 114)', darkWa.hover.fill)
  await call.hover()
  await page.waitForTimeout(900)
  await page.locator('.detail-header').screenshot({ path: `${OUT}/contact-buttons-dark.png` })
  await ctx.close()

  // --- Agents have no Archived view ---
  const actx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const agent = await actx.newPage()
  watch(agent)
  await login(agent, 'Agent')
  await agent.waitForSelector('.sidebar')
  await agent.locator('.sidebar nav').getByRole('button', { name: 'Leads' }).click()
  await agent.locator('.leads-table').waitFor()
  check('agent: no Archived button', (await agent.getByRole('button', { name: 'Archived', exact: true }).count()) === 0)
  await actx.close()

  // ============================ PHONE (manager) ============================
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const m = await mctx.newPage()
  watch(m)
  await login(m, 'Manager')
  await m.waitForSelector('.m-bottom-nav')
  await m.locator('.m-bottom-nav button', { hasText: 'Leads' }).click()
  const card = m.locator('.m-lead-card').first()
  await card.waitFor()
  const mName = (await card.locator('strong').first().innerText()).trim()
  await card.click()
  const mCall = m.locator('.m-detail-contact .contact-btn--call')
  const mWa = m.locator('.m-detail-contact .contact-btn--whatsapp')
  await mCall.waitFor()
  const mStyle = await mCall.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, ink: getComputedStyle(el).color }))
  check('phone (light): white header, light buttons', mStyle.bg === 'rgb(232, 232, 232)' && mStyle.ink === 'rgb(9, 9, 9)' && (await m.locator('.m-detail-header').evaluate((el) => getComputedStyle(el).backgroundColor)) === 'rgb(255, 255, 255)', JSON.stringify(mStyle))
  const shape = (el) => {
    const s = getComputedStyle(el)
    return `${s.borderRadius}|${s.backgroundColor}|${s.height}`
  }
  const callShape = await mCall.evaluate(shape)
  const waShape = await mWa.evaluate(shape)
  check('phone: Call and WhatsApp share the same shape, colour and height', callShape === waShape, `${callShape} vs ${waShape}`)
  const cBox = await mCall.boundingBox()
  const wBox = await mWa.boundingBox()
  check('phone: both buttons fit side by side on the screen', cBox.x >= 0 && wBox.x + wBox.width <= 390 && cBox.x + cBox.width <= wBox.x, JSON.stringify([cBox, wBox]))
  check('phone: logos sit inside their buttons', inside(cBox, await mCall.locator('svg').boundingBox()) && inside(wBox, await mWa.locator('svg').boundingBox()))
  check('phone: WhatsApp fills green-teal, Call burgundy', (await mWa.evaluate((el) => getComputedStyle(el, '::after').backgroundColor)) === 'rgb(0, 122, 114)' && (await mCall.evaluate((el) => getComputedStyle(el, '::after').backgroundColor)) === 'rgb(113, 19, 35)')
  const logoGap = await mWa.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el.firstChild)
    return el.querySelector('svg').getBoundingClientRect().left - range.getBoundingClientRect().right
  })
  check('phone: the WhatsApp logo follows its label, not on top of it', logoGap >= -1, String(logoGap))
  await m.mouse.move(0, 0)
  await m.waitForTimeout(900)
  await m.locator('.m-detail-header').screenshot({ path: `${OUT}/contact-buttons-phone.png` })
  await m.evaluate(() => (document.documentElement.dataset.mobileTheme = 'dark'))
  await m.waitForTimeout(500) // the buttons fade between themes
  const mDark = await mCall.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, ink: getComputedStyle(el).color }))
  const mHeadDark = await m.locator('.m-detail-header').evaluate((el) => getComputedStyle(el).backgroundColor)
  check('phone (dark): black header, dark buttons', mDark.bg === 'rgb(36, 32, 34)' && mDark.ink === 'rgb(247, 244, 245)' && mHeadDark === 'rgb(5, 5, 6)', JSON.stringify([mDark, mHeadDark]))
  await m.locator('.m-detail-header').screenshot({ path: `${OUT}/contact-buttons-phone-dark.png` })
  await m.evaluate(() => (document.documentElement.dataset.mobileTheme = 'light'))

  // Archive on the phone, then restore from More → Archived leads.
  m.once('dialog', (d) => d.accept())
  await m.getByRole('button', { name: 'Archive lead' }).click()
  await m.locator('.m-toast', { hasText: `${mName} archived` }).waitFor({ timeout: 10000 })
  await m.locator('.m-bottom-nav button', { hasText: 'More' }).click()
  await m.getByRole('button', { name: 'Archived leads' }).click()
  const mRow = m.locator('.archived-leads li', { hasText: mName })
  await mRow.waitFor({ timeout: 10000 })
  check('phone: archived lead listed under More → Archived leads', true)
  check('phone (light): inner page header is white', (await m.locator('.m-feature-header').evaluate((el) => getComputedStyle(el).backgroundColor)) === 'rgb(255, 255, 255)')
  await m.screenshot({ path: `${OUT}/archived-leads-phone.png` })
  const mRowBox = await mRow.boundingBox()
  check('phone: archived list fits the screen', mRowBox.x >= 0 && mRowBox.x + mRowBox.width <= 390, JSON.stringify(mRowBox))
  await mRow.getByRole('button', { name: `Restore ${mName}` }).click()
  await mRow.waitFor({ state: 'detached', timeout: 10000 })
  await m.getByRole('button', { name: 'Back' }).click()
  await m.locator('.m-bottom-nav button', { hasText: 'Leads' }).click()
  check('phone: the restored lead is back in Leads', (await m.locator('.m-lead-card', { hasText: mName }).count()) >= 1)
  await mctx.close()

  const relevant = errors.filter((e) => !/favicon|Failed to load resource/.test(e))
  check('no page errors', relevant.length === 0, relevant.join(' | '))

  await browser.close()
  const failed = results.filter((r) => !r.ok).length
  console.log(`\n${results.length - failed}/${results.length} checks passed`)
  process.exit(failed ? 1 : 0)
})()
