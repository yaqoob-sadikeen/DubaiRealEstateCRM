const { BASE, OUTPUT_DIR, launchBrowser, assertLocalDatabase } = require('./lib.cjs')
const OUT = OUTPUT_DIR
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

const inspect = () => {
  const parse = (c) => (c.match(/[\d.]+/g) || []).map(Number)
  const lum = ([r, g, b]) => {
    const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
  }
  const contrast = (a, b) => {
    const [x, y] = [lum(parse(a)), lum(parse(b))].sort((m, n) => n - m)
    return +((x + 0.05) / (y + 0.05)).toFixed(2)
  }
  // Blend a translucent colour over a base colour
  const over = (top, base) => {
    const t = parse(top), b = parse(base)
    const a = t.length > 3 ? t[3] : 1
    return `rgb(${[0, 1, 2].map((i) => Math.round(t[i] * a + b[i] * (1 - a))).join(', ')})`
  }
  let el = document.querySelector('.team-grid'), pageBg = 'rgb(255, 255, 255)'
  while (el) {
    const c = getComputedStyle(el).backgroundColor
    if (c && !/rgba\(.*, 0\)$/.test(c)) { pageBg = c; break }
    el = el.parentElement
  }
  return [...document.querySelectorAll('.team-card')].map((card) => {
    const cs = getComputedStyle(card)
    const before = getComputedStyle(card, '::before')
    const surface = cs.backgroundImage.includes('34, 32, 36') ? 'rgb(28, 26, 30)' : pageBg
    const c = (sel) => getComputedStyle(card.querySelector(sel)).color
    const pill = card.querySelector('.role-pill')
    const pillBg = over(getComputedStyle(pill).backgroundColor, surface)
    const btn = card.querySelector('.outline-btn')
    const bcs = getComputedStyle(btn)
    return {
      name: card.querySelector('h2').textContent,
      radius: cs.borderTopLeftRadius,
      border: cs.borderTopWidth,
      shadows: (cs.boxShadow.match(/rgba?\(/g) || []).length,
      bgImage: cs.backgroundImage,
      bgColor: cs.backgroundColor,
      shine: before.animationName,
      nameC: contrast(c('h2'), surface),
      statC: contrast(c('.team-stats strong'), surface),
      labelC: contrast(c('.team-stats span'), surface),
      langC: contrast(c('.language-list span'), surface),
      pillC: contrast(getComputedStyle(pill).color, pillBg),
      btnBg: bcs.backgroundColor,
      btnC: contrast(bcs.color, bcs.backgroundColor),
    }
  })
}
const min = (cards, k) => Math.min(...cards.map((c) => c[k]))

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
    await page.waitForSelector('.sidebar')
    await page.locator('.sidebar nav button', { hasText: 'Team' }).click()
    await page.waitForSelector('.team-card')
    await page.waitForTimeout(400)
  }

  await open('Light')
  let cards = await page.evaluate(inspect)
  check('every member has a card (admin, two managers’ teams, one agent without a manager)', cards.length === 8, cards.map((c) => c.name).join(', '))
  check('30px rounded corners', cards.every((c) => c.radius === '30px'))
  check('no flat panel border', cards.every((c) => c.border === '0px'), cards[0].border)
  check('4-layer metallic shadow', cards.every((c) => c.shadows === 4))
  check('shine animation running', cards.every((c) => c.shine === 'stat-shine'))
  check('light: see-through metallic surface', cards.every((c) => c.bgColor === 'rgba(0, 0, 0, 0)' && c.bgImage.includes('rgba(224, 224, 224, 0)')))
  check('light: name readable', min(cards, 'nameC') >= 4.5, String(min(cards, 'nameC')))
  check('light: stats readable', min(cards, 'statC') >= 4.5 && min(cards, 'labelC') >= 4.5, `${min(cards, 'statC')} / ${min(cards, 'labelC')}`)
  check('light: role pill readable', min(cards, 'pillC') >= 4.5, String(min(cards, 'pillC')))
  // Card layout inside one team (Suhail's: him and three agents).
  const teamTops = () =>
    page.$$eval('[aria-label="Suhail Sadikeen’s team"] .team-card', (els) => els.map((e) => Math.round(e.getBoundingClientRect().top)))
  const tops = await teamTops()
  check('3 cards per row on a wide window', tops[0] === tops[1] && tops[1] === tops[2] && tops[3] > tops[0], tops.join(','))
  await page.screenshot({ path: `${OUT}/team-light.png` })

  // View profile still works
  await page.locator('.team-card').first().getByRole('button', { name: /View profile/ }).click()
  check('"View profile" opens the profile', (await page.locator('.team-profile-body').count()) === 1)
  await page.locator('.desktop-modal-footer').getByRole('button', { name: 'Close' }).click()

  // Dark via header switch
  await page.locator('.topbar-actions label').first().click()
  await page.waitForTimeout(500)
  cards = await page.evaluate(inspect)
  check('dark: card surface is dark, not white', cards.every((c) => c.bgImage.includes('34, 32, 36')))
  check('dark: name readable', min(cards, 'nameC') >= 4.5, String(min(cards, 'nameC')))
  check('dark: stats readable', min(cards, 'statC') >= 4.5 && min(cards, 'labelC') >= 4.5, `${min(cards, 'statC')} / ${min(cards, 'labelC')}`)
  check('dark: language tags readable', min(cards, 'langC') >= 4.5, String(min(cards, 'langC')))
  check('dark: role pill readable', min(cards, 'pillC') >= 4.5, String(min(cards, 'pillC')))
  check('dark: "View profile" button is dark', cards.every((c) => c.btnBg === 'rgb(33, 30, 32)') && min(cards, 'btnC') >= 4.5, cards[0].btnBg)
  await page.screenshot({ path: `${OUT}/team-dark.png` })

  // System + OS dark
  await open('System')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForTimeout(400)
  cards = await page.evaluate(inspect)
  check('system dark: card surface is dark', cards.every((c) => c.bgImage.includes('34, 32, 36')))
  check('system dark: text readable', min(cards, 'nameC') >= 4.5 && min(cards, 'statC') >= 4.5 && min(cards, 'langC') >= 4.5)
  check('system dark: "View profile" button is dark', cards.every((c) => c.btnBg === 'rgb(33, 30, 32)'), cards[0].btnBg)
  await page.emulateMedia({ colorScheme: 'light' })

  // Narrower windows
  await page.setViewportSize({ width: 1000, height: 900 })
  await page.waitForTimeout(300)
  const tops2 = await teamTops()
  check('2 cards per row on a narrower window', tops2[0] === tops2[1] && tops2[2] > tops2[0], tops2.join(','))
  await page.screenshot({ path: `${OUT}/team-narrow.png` })

  // Dashboard stat cards unchanged
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.locator('.sidebar nav button', { hasText: 'Dashboard' }).click()
  const stat = await page.$eval('.stat-card', (e) => {
    const s = getComputedStyle(e)
    return { display: s.display, radius: s.borderTopLeftRadius, padding: s.padding }
  })
  check('dashboard stat cards keep their layout', stat.display === 'grid' && stat.radius === '30px' && stat.padding === '19px', JSON.stringify(stat))

  check('no browser errors', errors.length === 0, errors.slice(0, 3).join(' | '))
  await browser.close()
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`)
})().catch((e) => {
  console.error('TEST CRASH:', e.message.split('\n').slice(0, 8).join('\n'))
  process.exit(2)
})
