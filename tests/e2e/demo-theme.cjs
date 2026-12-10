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
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()))
  const login = async () => {
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
    await page.getByRole('button', { name: /^Admin/ }).click()
    await page.waitForSelector('.topbar')
  }
  const theme = () => page.evaluate(() => document.documentElement.dataset.desktopTheme)
  const stored = () => page.evaluate(() => localStorage.getItem('svish-desktop-theme'))

  await login()
  await page.evaluate(() => localStorage.removeItem('svish-desktop-theme'))
  await login()
  const sw = page.getByRole('switch', { name: 'Dark mode' })
  check('switch is in the header', (await page.locator('.topbar-actions').getByRole('switch').count()) === 1)

  const swBox = await page.locator('.topbar-actions label').first().boundingBox()
  const bellBox = await page.locator('.topbar-actions .notification').boundingBox()
  check('switch sits immediately left of the bell', swBox.x + swBox.width < bellBox.x && bellBox.x - (swBox.x + swBox.width) < 30, `gap ${Math.round(bellBox.x - swBox.x - swBox.width)}px`)
  check('switch is about 39×22', Math.round(swBox.width) === 39 && Math.round(swBox.height) === 22, `${swBox.width}×${swBox.height}`)
  check('starts off in light mode (system light)', !(await sw.isChecked()))
  await page.screenshot({ path: `${OUT}/theme-light.png`, clip: { x: 1000, y: 0, width: 440, height: 70 }, scale: 'device' })

  await page.locator('.topbar-actions label').first().click()
  await page.waitForTimeout(500)
  check('click turns dark mode on', (await sw.isChecked()) && (await theme()) === 'dark', `theme=${await theme()}`)
  check('dark choice saved', (await stored()) === 'Dark')
  const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.content')).backgroundColor)
  check('page actually turns dark', bg === 'rgb(11, 11, 13)', bg)
  await page.screenshot({ path: `${OUT}/theme-dark.png` })
  await page.screenshot({ path: `${OUT}/theme-dark-header.png`, clip: { x: 1000, y: 0, width: 440, height: 70 }, scale: 'device' })

  // Settings page reflects the switch
  await page.locator('.sidebar nav button', { hasText: 'Settings' }).click()
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'General', exact: true }).click()
  await page.waitForTimeout(300)
  const active = await page.locator(".settings-choice:has-text('Appearance') button.active").first().textContent()
  check('Settings shows "Dark" after using the switch', active?.trim() === 'Dark', active)

  // Settings change updates the switch
  await page.locator('.settings-choice', { hasText: 'Appearance' }).getByRole('button', { name: 'Light' }).click()
  await page.waitForTimeout(300)
  check('choosing Light in Settings turns the switch off', !(await sw.isChecked()) && (await theme()) === 'light')

  // Switch updates Settings while it is open
  await page.locator('.topbar-actions label').first().click()
  await page.waitForTimeout(300)
  const active2 = await page.locator(".settings-choice:has-text('Appearance') button.active").first().textContent()
  check('switch updates the open Settings page', active2?.trim() === 'Dark', active2)

  // Keyboard
  await sw.focus()
  await page.keyboard.press('Space')
  await page.waitForTimeout(300)
  check('Space key toggles the switch', !(await sw.isChecked()) && (await theme()) === 'light')

  // Persistence after reload
  await page.keyboard.press('Space')
  await page.waitForTimeout(200)
  await login()
  check('dark mode remembered after reload', (await page.getByRole('switch', { name: 'Dark mode' }).isChecked()) && (await theme()) === 'dark')

  // System mode follows the OS
  await page.locator('.sidebar nav button', { hasText: 'Settings' }).click()
  await page.getByRole('button', { name: 'General', exact: true }).click()
  await page.locator('.settings-choice', { hasText: 'Appearance' }).getByRole('button', { name: 'System' }).click()
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForTimeout(300)
  check('System + OS dark → switch shows dark', await page.getByRole('switch', { name: 'Dark mode' }).isChecked())
  await page.emulateMedia({ colorScheme: 'light' })
  await page.waitForTimeout(300)
  check('System + OS light → switch shows light', !(await page.getByRole('switch', { name: 'Dark mode' }).isChecked()))

  check('no browser errors', errors.length === 0, errors.slice(0, 4).join(' | '))
  await browser.close()
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`)
})().catch((e) => {
  console.error('TEST CRASH:', e.message.split('\n').slice(0, 8).join('\n'))
  process.exit(2)
})
