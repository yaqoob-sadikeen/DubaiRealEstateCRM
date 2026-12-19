// Sharing a property (copy on desktop, the phone's share menu on mobile), the
// portal switches on the property form, the Portal listings and WhatsApp
// settings, the composer without WhatsApp sending, and the ringing bell button.
const { BASE, OUTPUT_DIR, launchBrowser } = require('./lib.cjs')
const OUT = OUTPUT_DIR
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

const login = async (page, role) => {
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.evaluate(() => localStorage.setItem('svish-desktop-theme', 'Light'))
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.getByRole('button', { name: new RegExp(`^${role}`) }).click()
}

;(async () => {
  const browser = await launchBrowser()
  const errors = []
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  }

  // ============================ DESKTOP (manager) ============================
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] })
  const page = await ctx.newPage()
  watch(page)
  await page.addInitScript(() => {
    window.__opened = []
    window.open = (url) => {
      window.__opened.push(String(url))
      return null
    }
  })
  await login(page, 'Manager')
  await page.waitForSelector('.sidebar')

  // --- Bell button (Uiverse) ---
  const bell = page.locator('.topbar-actions .bell-ring-btn')
  const bellStyle = await bell.evaluate((el) => {
    const s = getComputedStyle(el)
    return { w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height, bg: s.backgroundColor, radius: s.borderRadius }
  })
  check('bell: 50px tap area with no background circle', bellStyle.w === 50 && bellStyle.h === 50 && bellStyle.bg === 'rgba(0, 0, 0, 0)', JSON.stringify(bellStyle))
  const bellFill = await bell.locator('svg path').evaluate((el) => getComputedStyle(el).fill)
  check('bell: icon in the dark text colour on the white bar', bellFill === 'rgb(51, 46, 48)', bellFill)
  await bell.hover()
  // The ring lasts 0.9 s.
  await page.waitForTimeout(450)
  const hover = await bell.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, anim: getComputedStyle(el.querySelector('svg')).animationName }))
  check('bell: rings on hover, still no circle', hover.bg === 'rgba(0, 0, 0, 0)' && hover.anim === 'bellRing', JSON.stringify(hover))
  await page.screenshot({ path: `${OUT}/bell-desktop.png`, clip: { x: 1100, y: 0, width: 340, height: 80 } })
  await bell.click()
  check('bell: still opens the notifications', await page.locator('.desktop-notifications').isVisible())
  await bell.click()

  // --- Portal switches on the property form ---
  await page.locator('.sidebar nav button', { hasText: 'Properties' }).click()
  await page.getByRole('button', { name: /Marina Vista · Tower 2/ }).first().click()
  const detail = page.getByRole('dialog', { name: 'Marina Vista · Tower 2' })
  await detail.getByRole('button', { name: 'Edit property' }).click()
  const form = page.getByRole('dialog', { name: 'Edit property' })
  check('form: manager sees "List on the portals"', await form.getByText('List on the portals').isVisible())
  await form.getByLabel('Property Finder').check()
  await form.getByRole('button', { name: 'Save property' }).click()
  check('form: listing without a permit is refused', (await form.getByRole('alert').innerText().catch(() => '')).includes('permit number'))
  await form.getByLabel(/^Permit no\./).fill('7123456789')
  await form.getByLabel('Bayut & dubizzle').check()
  await form.getByRole('button', { name: 'Save property' }).click()
  await form.waitFor({ state: 'detached' })
  const card = page.getByRole('button', { name: /Marina Vista · Tower 2/ }).first()
  const cardText = await card.innerText()
  check('card: shows Property Finder and Bayut', cardText.includes('Property Finder') && cardText.includes('Bayut'), cardText)

  // --- Share (desktop copies the text) ---
  await card.click()
  check('detail: portal reference shown', (await detail.innerText()).includes('Portal reference'))
  await detail.getByRole('button', { name: 'Share' }).click()
  const share = page.getByRole('dialog', { name: 'Share Marina Vista · Tower 2' })
  const preview = await share.getByLabel('Message').innerText()
  check(
    'share: message has price, size, area and permit',
    ['Marina Vista · Tower 2', 'AED 2,480,000', '2 bedrooms', '1,148 sq ft', 'Dubai Marina', 'Permit no. 7123456789'].every((part) => preview.includes(part)),
    preview,
  )
  check('share: desktop offers "Copy details"', (await share.getByRole('button', { name: 'Copy details' }).count()) === 1 && (await share.getByRole('button', { name: 'Share…' }).count()) === 0)
  const leadOptions = await share.getByLabel('Sharing with').locator('option').allInnerTexts()
  check('share: can pick a lead to note it on', leadOptions.length > 2, leadOptions.slice(0, 4).join(', '))
  const leadName = leadOptions[1]
  await share.getByLabel('Sharing with').selectOption({ label: leadName })
  await page.screenshot({ path: `${OUT}/share-desktop.png` })
  await share.getByRole('button', { name: 'Copy details' }).click()
  await share.waitFor({ state: 'detached' })
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  check('share: text copied to the clipboard', copied.replace(/\r\n/g, '\n').trim() === preview.trim(), `${copied.length} vs ${preview.length} chars`)
  await page.keyboard.press('Escape')

  // The share is noted on the lead's timeline.
  await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()
  await page.locator('.leads-table tbody tr', { hasText: leadName }).first().click()
  await page.waitForTimeout(400)
  check('share: noted on the lead timeline', (await page.locator('body').innerText()).includes('Shared Marina Vista · Tower 2 (AED 2,480,000)'))

  // --- WhatsApp composer without the Business connection (demo) ---
  await page.getByRole('button', { name: /^WhatsApp/ }).first().click()
  const composer = page.getByRole('dialog', { name: new RegExp(`^WhatsApp ${leadName}`) })
  await composer.waitFor()
  await page.waitForTimeout(300)
  check('composer: opens WhatsApp when sending isn’t connected', (await composer.getByRole('button', { name: 'Open WhatsApp' }).count()) === 1 && (await composer.getByRole('button', { name: /Send from CRM/ }).count()) === 0)
  check('composer: no conversation panel', (await composer.getByLabel('WhatsApp conversation').count()) === 0)
  await composer.getByRole('button', { name: 'Cancel' }).click()
  await ctx.close()

  // ============================ DESKTOP (agent) ============================
  const actx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const agent = await actx.newPage()
  watch(agent)
  await login(agent, 'Agent')
  await agent.locator('.sidebar nav button', { hasText: 'Properties' }).click()
  await agent.getByRole('button', { name: '+ Add property' }).click()
  check('form: agents can’t choose portals', (await agent.getByRole('dialog', { name: 'Add property' }).getByText('List on the portals').count()) === 0)
  await actx.close()

  // ============================ DESKTOP (admin settings) ============================
  const sctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const admin = await sctx.newPage()
  watch(admin)
  await login(admin, 'Admin')
  await admin.locator('.sidebar nav button', { hasText: 'Settings' }).click()
  await admin.getByRole('radio', { name: 'Portal listings' }).click()
  const portals = admin.locator('.settings-panel, main').first()
  await admin.getByRole('region', { name: 'Property Finder' }).waitFor()
  const portalText = await portals.innerText()
  check('settings: Portal listings shows both portals', ['Property Finder', 'Bayut & dubizzle', 'No link yet'].every((part) => portalText.includes(part)))
  await admin.getByRole('region', { name: 'Property Finder' }).getByRole('button', { name: 'Create feed link' }).click()
  check('settings: demo can’t create links', await admin.locator('[role=alert]', { hasText: 'real account' }).waitFor({ timeout: 5000 }).then(() => true, () => false))
  await admin.screenshot({ path: `${OUT}/settings-portals.png` })
  await admin.getByRole('radio', { name: 'WhatsApp templates' }).click()
  const connection = admin.getByRole('region', { name: 'WhatsApp sending' })
  await connection.waitFor()
  check('settings: WhatsApp sending shows "Not connected" with set-up steps', (await connection.innerText()).includes('Not connected') && (await connection.innerText()).includes('/api/whatsapp/webhook'))
  await sctx.close()

  // ============================ PHONE (manager) ============================
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const m = await mctx.newPage()
  watch(m)
  // Record what the phone's share menu receives.
  await m.addInitScript(() => {
    window.__shared = []
    navigator.share = async (data) => {
      window.__shared.push({ title: data.title, text: data.text, files: (data.files || []).length })
    }
    navigator.canShare = () => true
  })
  await login(m, 'Manager')
  await m.waitForSelector('.m-bottom-nav')
  const mBell = m.locator('.m-topbar .bell-ring-btn')
  const mBox = await mBell.boundingBox()
  check('phone bell: the same 50px tap area', Math.round(mBox.width) === 50 && Math.round(mBox.height) === 50, `${mBox.width}×${mBox.height}`)
  const mBell2 = await mBell.evaluate((el) => ({
    bg: getComputedStyle(el).backgroundColor,
    fill: getComputedStyle(el.querySelector('path')).fill,
    ink: getComputedStyle(el.closest('.m-topbar')).color,
  }))
  check('phone bell: the bar\'s text colour, no circle', mBell2.bg === 'rgba(0, 0, 0, 0)' && mBell2.fill === mBell2.ink, JSON.stringify(mBell2))
  await m.screenshot({ path: `${OUT}/bell-mobile.png`, clip: { x: 0, y: 0, width: 390, height: 120 } })
  await m.locator('nav button', { hasText: 'More' }).click()
  await m.getByRole('button', { name: /^Properties/ }).click()
  await m.getByRole('button', { name: /Burj Royale 1BR/ }).first().click()
  await m.getByRole('dialog', { name: 'Burj Royale 1BR' }).getByRole('button', { name: 'Share' }).click()
  const mShare = m.getByRole('dialog', { name: 'Share Burj Royale 1BR' })
  check('phone share: uses the share menu', (await mShare.getByRole('button', { name: 'Share…' }).count()) === 1 && (await mShare.getByRole('button', { name: 'Copy text' }).count()) === 1)
  await m.screenshot({ path: `${OUT}/share-mobile.png` })
  await mShare.getByRole('button', { name: 'Share…' }).click()
  await mShare.waitFor({ state: 'detached' })
  const shared = await m.evaluate(() => window.__shared)
  check('phone share: title and details handed to the share menu', shared.length === 1 && shared[0].title === 'Burj Royale 1BR' && shared[0].text.includes('AED 1,850,000'), JSON.stringify(shared))
  check('phone share: confirmation shown', (await m.locator('body').innerText()).includes('Property shared'))
  await mctx.close()

  check('no browser errors', errors.length === 0, errors.slice(0, 4).join(' | '))
  await browser.close()
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`)
  process.exit(results.every((r) => r.ok) ? 0 : 1)
})().catch((e) => {
  console.error('CRASH', e)
  process.exit(1)
})
