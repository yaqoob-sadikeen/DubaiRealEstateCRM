const { BASE, OUTPUT_DIR, launchBrowser, assertLocalDatabase } = require('./lib.cjs')
const OUT = OUTPUT_DIR
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

// Relative luminance / contrast ratio helpers (run in page)
const inspect = () => {
  const parse = (c) => (c.match(/[\d.]+/g) || []).map(Number)
  const lum = ([r, g, b]) => {
    const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
  }
  const contrast = (a, b) => {
    const [x, y] = [lum(parse(a)), lum(parse(b))].sort((m, n) => n - m)
    return (x + 0.05) / (y + 0.05)
  }
  // First ancestor with an opaque background (light-mode cards are see-through).
  let el = document.querySelector('.stat-grid'), pageBg = 'rgb(255, 255, 255)'
  while (el) {
    const c = getComputedStyle(el).backgroundColor
    if (c && !c.startsWith('rgba(0, 0, 0, 0)') && !/rgba\(.*, 0\)$/.test(c)) { pageBg = c; break }
    el = el.parentElement
  }
  return [...document.querySelectorAll('.stat-card')].map((card) => {
    const cs = getComputedStyle(card)
    const before = getComputedStyle(card, '::before')
    const strong = card.querySelector('strong')
    const span = card.querySelector('span')
    const icon = card.querySelector('.stat-icon')
    // A dark card surface is the darker end of its gradient; light mode is transparent over the page.
    const surface = cs.backgroundImage.includes('34, 32, 36') ? 'rgb(28, 26, 30)' : pageBg
    return {
      text: card.innerText.replace(/\n/g, ' | '),
      radius: cs.borderTopLeftRadius,
      shadow: (cs.boxShadow.match(/rgba?\(/g) || []).length, pageBg,
      bgImage: cs.backgroundImage.slice(0, 60),
      bgColor: cs.backgroundColor,
      shineAnim: before.animationName,
      shineZ: before.zIndex,
      shinePointer: before.pointerEvents,
      valueContrast: contrast(getComputedStyle(strong).color, surface).toFixed(2),
      labelContrast: contrast(getComputedStyle(span).color, surface).toFixed(2),
      iconBg: getComputedStyle(icon).backgroundColor,
    }
  })
}

;(async () => {
  const browser = await launchBrowser()
  const errors = []
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  const open = async (theme) => {
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
    await page.evaluate((t) => localStorage.setItem('svish-desktop-theme', t), theme)
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
    await page.getByRole('button', { name: /^Admin/ }).click()
    await page.waitForSelector('.stat-card')
    await page.waitForTimeout(400)
  }

  // Light
  await open('Light')
  let cards = await page.evaluate(inspect)
  check('4 stat cards render', cards.length === 4, cards.map((c) => c.text).join('  //  '))
  check('labels kept, sample numbers gone', cards[0].text.includes('New leads this week') && !cards[0].text.includes('+12%') && !cards[3].text.includes('AED 18.4M'), cards.map((c) => c.text).join(' // '))
  check('30px rounded corners', cards.every((c) => c.radius === '30px'), cards[0].radius)
  check('4-layer metallic shadow', cards.every((c) => c.shadow === 4), String(cards[0].shadow))
  check('shine animation running', cards.every((c) => c.shineAnim === 'stat-shine'), cards[0].shineAnim)
  check('shine sits behind the content', cards.every((c) => c.shineZ === '-1' && c.shinePointer === 'none'))
  check('light: see-through surface over page ' + cards[0].pageBg, cards[0].bgColor === 'rgba(0, 0, 0, 0)' && cards[0].bgImage.includes('rgba(224, 224, 224, 0)'), cards[0].bgImage)
  check('light: value text readable (≥4.5:1)', cards.every((c) => +c.valueContrast >= 4.5), cards.map((c) => c.valueContrast).join(', '))
  check('light: label text readable (≥4.5:1)', cards.every((c) => +c.labelContrast >= 4.5), cards.map((c) => c.labelContrast).join(', '))
  await page.screenshot({ path: `${OUT}/stat-light.png`, clip: { x: 252, y: 70, width: 1188, height: 270 } })
  await page.screenshot({ path: `${OUT}/stat-light-full.png` })

  // Dark via the header switch
  await page.locator('.topbar-actions label').first().click()
  await page.waitForTimeout(500)
  cards = await page.evaluate(inspect)
  check('dark: card surface is dark, not white', cards.every((c) => c.bgImage.includes('34, 32, 36')), cards[0].bgImage)
  check('dark: icon tiles are not light pastel', cards.every((c) => !/rgb\((2[3-5]\d), (2[0-5]\d), (2[0-5]\d)\)/.test(c.iconBg)), cards.map((c) => c.iconBg).join(', '))
  check('dark: value text readable (≥4.5:1)', cards.every((c) => +c.valueContrast >= 4.5), cards.map((c) => c.valueContrast).join(', '))
  check('dark: label text readable (≥4.5:1)', cards.every((c) => +c.labelContrast >= 4.5), cards.map((c) => c.labelContrast).join(', '))
  check('dark: shine still running', cards.every((c) => c.shineAnim === 'stat-shine'))
  await page.screenshot({ path: `${OUT}/stat-dark.png`, clip: { x: 252, y: 70, width: 1188, height: 270 } })

  // System theme following an OS dark preference
  await open('System')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForTimeout(400)
  cards = await page.evaluate(inspect)
  check('system dark: card surface is dark', cards.every((c) => c.bgImage.includes('34, 32, 36')), cards[0].bgImage)
  await page.emulateMedia({ colorScheme: 'light' })

  // Narrow desktop: 2 columns
  await page.setViewportSize({ width: 1000, height: 900 })
  await page.waitForTimeout(300)
  const tops = await page.$$eval('.stat-card', (els) => els.map((e) => Math.round(e.getBoundingClientRect().top)))
  check('narrow window: 2×2 grid', tops[0] === tops[1] && tops[2] === tops[3] && tops[2] > tops[0], tops.join(','))
  await page.screenshot({ path: `${OUT}/stat-narrow.png`, clip: { x: 0, y: 70, width: 1000, height: 420 } })

  check('no browser errors', errors.length === 0, errors.slice(0, 3).join(' | '))
  await browser.close()
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`)
})().catch((e) => {
  console.error('TEST CRASH:', e.message.split('\n').slice(0, 8).join('\n'))
  process.exit(2)
})
