// The official logo: reversed (white & burgundy) on black — login panel, and the
// desktop sidebar and phone header in dark mode — with no white box; primary
// (black & burgundy) artwork on white — phone login card, and the desktop sidebar
// and phone header in light mode. The phone header has only the bell.
const { BASE, OUTPUT_DIR, launchBrowser } = require('./lib.cjs')
const OUT = OUTPUT_DIR
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

/** src, loaded size and computed background of an <img>. */
const logoInfo = (locator) =>
  locator.evaluate((img) => ({
    src: new URL(img.currentSrc || img.src).pathname,
    loaded: img.complete && img.naturalWidth > 0,
    background: getComputedStyle(img).backgroundColor,
    width: img.getBoundingClientRect().width,
    height: img.getBoundingClientRect().height,
  }))
const transparent = (bg) => bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent'

;(async () => {
  const browser = await launchBrowser()
  const errors = []
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()))
  }

  // ================= Desktop =================
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' })
  const page = await ctx.newPage()
  watch(page)
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  const panel = await logoInfo(page.locator('.login-brand-content .brand img'))
  check('login panel: official reversed logo', panel.src === '/brand/svish-realty-reversed.svg' && panel.loaded, panel.src)
  check('login panel: no white box', transparent(panel.background), panel.background)

  await page.getByRole('button', { name: /^Admin/ }).click()
  await page.waitForSelector('.topbar')
  const sidebarBg = () => page.locator('.sidebar').evaluate((el) => getComputedStyle(el).backgroundColor)
  check('sidebar (light): white', (await sidebarBg()) === 'rgb(255, 255, 255)', await sidebarBg())
  check('sidebar (light): one logo shown', (await page.locator('.sidebar .brand img:visible').count()) === 1)
  const side = await logoInfo(page.locator('.sidebar .brand img:visible'))
  check('sidebar (light): official primary logo', side.src === '/brand/svish-realty-primary.svg' && side.loaded, side.src)
  check('sidebar: no white box', transparent(side.background), side.background)
  check('sidebar: logo is 104px tall and fits', Math.round(side.height) === 104 && side.width < 200, `${side.width}×${side.height}`)

  await page.getByRole('button', { name: 'Collapse menu' }).click()
  await page.waitForTimeout(300)
  const mark = await logoInfo(page.locator('.sidebar .brand img:visible'))
  check('collapsed sidebar: logo fits the 80px rail', mark.src === '/brand/svish-realty-primary.svg' && mark.loaded && mark.width <= 56, `${mark.width}px`)
  await page.getByRole('button', { name: 'Expand menu' }).click()

  // Dark mode: the sidebar turns dark and shows the reversed artwork.
  await page.evaluate(() => (document.documentElement.dataset.desktopTheme = 'dark'))
  check('sidebar (dark): not white', (await sidebarBg()) !== 'rgb(255, 255, 255)', await sidebarBg())
  check('sidebar (dark): one logo shown', (await page.locator('.sidebar .brand img:visible').count()) === 1)
  const dark = await logoInfo(page.locator('.sidebar .brand img:visible'))
  check('sidebar (dark): official reversed logo', dark.src === '/brand/svish-realty-reversed.svg' && dark.loaded, dark.src)
  await ctx.close()

  // ================= Mobile =================
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: 'light' })
  const m = await mctx.newPage()
  watch(m)
  await m.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  const card = await logoInfo(m.locator('.mobile-login-brand .brand img'))
  check('phone login card (white): official primary logo', card.src === '/brand/svish-realty-primary.svg' && card.loaded, card.src)

  await m.getByRole('button', { name: /^Agent/ }).click()
  await m.waitForSelector('.m-topbar')
  const header = m.locator('.m-topbar')
  check('phone header: no search button', (await header.getByRole('button', { name: 'Search leads' }).count()) === 0)
  check('phone header: one bell button', (await header.getByRole('button', { name: /^Notifications/ }).count()) === 1)
  const headerBg = () => header.evaluate((el) => getComputedStyle(el).backgroundColor)
  // The bar is 96% opaque (blur behind it), so browsers report it as color(srgb …).
  const isWhite = (bg) => /^rgba?\(255, 255, 255/.test(bg) || /^color\(srgb 1 1 1/.test(bg)
  const isBlack = (bg) => /^rgba?\(5, 5, 6/.test(bg) || /^color\(srgb 0\.0196\d* 0\.0196\d* 0\.0235/.test(bg)
  check('phone header (light): white', isWhite(await headerBg()), await headerBg())
  check('phone header (light): one logo shown', (await m.locator('.m-top-logo:visible').count()) === 1)
  const top = await logoInfo(m.locator('.m-top-logo:visible'))
  const firstCard = await m.locator('.m-main-home').boundingBox()
  check('phone header (light): official primary logo', top.src === '/brand/svish-realty-primary.svg' && top.loaded, top.src)
  check('phone header: logo is 70px tall', Math.round(top.height) === 70, `${top.height}px`)
  check('phone header: no white box', transparent(top.background), top.background)
  const hb = await header.boundingBox()
  const lb = await m.locator('.m-top-logo:visible').boundingBox()
  const bell = await header.getByRole('button', { name: /^Notifications/ }).boundingBox()
  check('phone header: logo centred', Math.abs(lb.x + lb.width / 2 - hb.width / 2) <= 2, `centre ${Math.round(lb.x + lb.width / 2)} of ${hb.width}`)
  check('phone header: logo clear of the bell', lb.x + lb.width < bell.x, `${Math.round(lb.x + lb.width)} < ${Math.round(bell.x)}`)
  check('phone home: content starts below the taller header', Math.round(firstCard.y) === 0 && (await m.locator('.m-main-home').evaluate((el) => parseFloat(getComputedStyle(el).paddingTop))) === Math.round(hb.height), `header ${hb.height}px`)
  await m.screenshot({ path: `${OUT}/brand-mobile-header.png`, clip: { x: 0, y: 0, width: 390, height: 160 } })

  // Dark mode: the bar turns black and shows the reversed artwork.
  await m.evaluate(() => (document.documentElement.dataset.mobileTheme = 'dark'))
  check('phone header (dark): black', isBlack(await headerBg()), await headerBg())
  check('phone header (dark): one logo shown', (await m.locator('.m-top-logo:visible').count()) === 1)
  const darkTop = await logoInfo(m.locator('.m-top-logo:visible'))
  check('phone header (dark): official reversed logo', darkTop.src === '/brand/svish-realty-reversed.svg' && darkTop.loaded, darkTop.src)
  await m.screenshot({ path: `${OUT}/brand-mobile-header-dark.png`, clip: { x: 0, y: 0, width: 390, height: 160 } })
  await mctx.close()

  check('no browser errors', errors.length === 0, errors.slice(0, 4).join(' | '))
  await browser.close()
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`)
})().catch((e) => {
  console.error('TEST CRASH:', e.message.split('\n').slice(0, 8).join('\n'))
  process.exit(2)
})
