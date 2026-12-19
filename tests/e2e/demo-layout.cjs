// Layout regressions: the bell's notification list (one full-width row per
// reminder, icon beside the text) and Settings → Pipeline & sources (stage name and
// type never overlap), in light and dark.
const { BASE, OUTPUT_DIR, launchBrowser } = require('./lib.cjs')
const OUT = OUTPUT_DIR
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

;(async () => {
  const browser = await launchBrowser()
  const errors = []
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()))
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.getByRole('button', { name: /^Admin/ }).click()
  await page.waitForSelector('.topbar')

  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-desktop-theme', t), theme)

    // ---- Bell ----
    await page.locator('.bell-ring-btn.notification').click()
    const panel = page.locator('.desktop-notifications')
    await panel.waitFor()
    const rows = await panel.locator('.notification-list .notification-row').evaluateAll((els) =>
      els.slice(0, 6).map((el) => {
        const r = el.getBoundingClientRect()
        const icon = el.querySelector(':scope > span').getBoundingClientRect()
        const text = el.querySelector(':scope > div').getBoundingClientRect()
        return { x: r.x, y: r.y, width: r.width, height: r.height, iconRight: icon.right, iconTop: icon.top, textLeft: text.left, textTop: text.top, align: getComputedStyle(el).textAlign }
      }),
    )
    const box = await panel.boundingBox()
    check(`${theme}: bell has reminders to check`, rows.length >= 2, `${rows.length} rows`)
    check(`${theme}: one full-width row per reminder`, rows.every((r) => Math.abs(r.width - (box.width - 2)) <= 12) && rows.every((r, i) => i === 0 || r.y >= rows[i - 1].y + rows[i - 1].height - 1), rows.map((r) => `${Math.round(r.x)},${Math.round(r.y)} w${Math.round(r.width)}`).slice(0, 3).join(' '))
    check(`${theme}: icon sits beside the text`, rows.every((r) => r.iconRight <= r.textLeft && Math.abs(r.iconTop - r.textTop) < 16))
    check(`${theme}: text is left-aligned`, rows.every((r) => r.align === 'left' || r.align === 'start'))
    if (theme === 'light') await panel.screenshot({ path: `${OUT}/layout-notifications.png` })
    await page.keyboard.press('Escape')
    await page.locator('.bell-ring-btn.notification').click()

    // ---- Pipeline & sources ----
    await page.locator('.sidebar nav button', { hasText: 'Settings' }).click()
    await page.getByRole('radio', { name: 'Pipeline & sources' }).click()
    const stages = await page.locator('.stage-row').evaluateAll((els) =>
      els.map((el) => {
        const box = (n) => {
          const r = n.getBoundingClientRect()
          return { x: r.x, y: r.y, width: r.width, height: r.height }
        }
        return { name: el.querySelector('strong').textContent, label: box(el.querySelector('strong')), type: box(el.querySelector('.stage-type')) }
      }),
    )
    check(`${theme}: all 7 stages listed`, stages.length === 7, `${stages.length}`)
    const clash = stages.filter((s) => overlaps(s.label, s.type) || s.type.x < s.label.x + s.label.width)
    check(`${theme}: stage name and type never overlap`, clash.length === 0, clash.map((s) => s.name).join(', '))
    if (theme === 'light') await page.locator('.settings-panel').screenshot({ path: `${OUT}/layout-pipeline.png` })
  }

  check('no browser errors', errors.length === 0, errors.slice(0, 4).join(' | '))
  await browser.close()
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`)
})().catch((e) => {
  console.error('TEST CRASH:', e.message.split('\n').slice(0, 8).join('\n'))
  process.exit(2)
})
