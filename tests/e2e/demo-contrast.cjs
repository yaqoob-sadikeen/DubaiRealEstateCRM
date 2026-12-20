// Text contrast on the main desktop screens, in light and dark mode: every
// visible piece of text must stand out from the background behind it
// (WCAG AA: 4.5:1 for normal text, 3:1 for large or bold-large text).
const { BASE, launchBrowser } = require('./lib.cjs')
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

/** Runs in the page: text elements whose contrast is below the AA minimum. */
function lowContrast() {
  // Any CSS colour (rgb, oklch, color-mix…) → {r,g,b,a}, by letting the browser draw it.
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const pen = canvas.getContext('2d', { willReadFrequently: true })
  const parse = (value) => {
    if (!value || value === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
    pen.clearRect(0, 0, 1, 1)
    pen.fillStyle = '#000'
    pen.fillStyle = value
    pen.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data
    return { r, g, b, a: a / 255 }
  }
  const lum = ({ r, g, b }) => {
    const c = [r, g, b].map((v) => {
      v /= 255
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  }
  const blend = (top, bottom) => ({
    r: top.r * top.a + bottom.r * (1 - top.a),
    g: top.g * top.a + bottom.g * (1 - top.a),
    b: top.b * top.a + bottom.b * (1 - top.a),
    a: 1,
  })
  /** The solid colour behind an element (stacking translucent layers). */
  const backdrop = (el) => {
    const layers = []
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      const style = getComputedStyle(node)
      if (style.backgroundImage !== 'none' && !style.backgroundImage.startsWith('url')) return null // gradients: skip
      const bg = parse(style.backgroundColor)
      if (bg && bg.a > 0) {
        layers.push(bg)
        if (bg.a >= 1) break
      }
    }
    let colour = { r: 255, g: 255, b: 255, a: 1 }
    const pageBg = parse(getComputedStyle(document.body).backgroundColor)
    if (pageBg && pageBg.a >= 1) colour = pageBg
    for (const layer of layers.reverse()) colour = blend(layer, colour)
    return colour
  }
  const out = []
  const root = document.querySelector('.app-main') || document.body
  for (const el of root.querySelectorAll('*')) {
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
    if (!own || el.closest('svg, [aria-hidden="true"], option')) continue
    const rect = el.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) continue
    const style = getComputedStyle(el)
    if (style.visibility === 'hidden' || Number(style.opacity) < 0.95 || el.matches(':disabled, [disabled] *')) continue
    if (el.closest('del, s, .done, .is-done, [data-done="true"]') || style.textDecorationLine.includes('line-through')) continue
    const fg = parse(style.color)
    const bg = backdrop(el)
    if (!fg || !bg) continue
    const text = blend(fg, bg)
    const [hi, lo] = [lum(text), lum(bg)].sort((a, b) => b - a)
    const ratio = (hi + 0.05) / (lo + 0.05)
    const size = parseFloat(style.fontSize)
    const bold = Number(style.fontWeight) >= 700
    const large = size >= 24 || (bold && size >= 18.66)
    const need = large ? 3 : 4.5
    if (ratio < need) out.push(`${ratio.toFixed(2)} "${el.textContent.trim().slice(0, 30)}" (${el.className || el.tagName})`)
  }
  return out
}

;(async () => {
  const browser = await launchBrowser()
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme })
    const page = await ctx.newPage()
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
    await page.evaluate(() => localStorage.removeItem('svish-desktop-theme'))
    await page.goto(BASE, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: /^Admin/ }).click()
    await page.waitForSelector('.sidebar')
    const screens = ['Dashboard', 'Leads', 'Pipeline', 'Deals', 'Properties', 'Tasks', 'Calendar', 'Reports', 'Team', 'Settings']
    for (const label of screens) {
      await page.locator('.sidebar nav button', { hasText: label }).first().click()
      // Screens load their code on first visit: wait for the page, not its placeholder.
      await page.waitForFunction(() => !document.querySelector('[aria-label="Loading page"]'), null, { timeout: 15000 }).catch(() => {})
      await page.waitForTimeout(400)
      const bad = await page.evaluate(lowContrast)
      check(`${scheme}: ${label} text is readable`, bad.length === 0, bad.slice(0, 5).join(' | '))
    }
    await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()
    await page.locator('.leads-table tbody tr').first().click()
    await page.waitForSelector('.detail-header')
    await page.waitForTimeout(400)
    const bad = await page.evaluate(lowContrast)
    check(`${scheme}: lead page text is readable`, bad.length === 0, bad.slice(0, 5).join(' | '))
    await ctx.close()
  }
  await browser.close()
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`)
  process.exit(results.every((r) => r.ok) ? 0 : 1)
})().catch((e) => {
  console.error('TEST CRASH:', e.message.split('\n').slice(0, 8).join('\n'))
  process.exit(2)
})
