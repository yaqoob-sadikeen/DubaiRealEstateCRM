// The team profile layout, the Convert to deal glow colours, the time wheel in
// due-time fields, and swipe-to-delete notifications, on desktop and phone, in
// the browser-only demo.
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
    for (const key of Object.keys(localStorage)) if (key.startsWith('svish-deleted-alerts')) localStorage.removeItem(key)
  })
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.getByRole('button', { name: new RegExp(`^${role}`) }).click()
}

/** Drags an element left by a share of its width with the mouse (pointer events). */
const dragLeft = async (page, locator, share) => {
  const box = await locator.boundingBox()
  const y = box.y + box.height / 2
  const startX = box.x + box.width - 20
  await page.mouse.move(startX, y)
  await page.mouse.down()
  const steps = 12
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(startX - (box.width * share * i) / steps, y)
    await page.waitForTimeout(16)
  }
  await page.mouse.up()
}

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

  // --- Team profile: email and languages never overlap ---
  await page.locator('.sidebar nav').getByRole('button', { name: 'Team' }).click()
  await page.locator('.team-card').first().waitFor()
  await page.locator('.team-card').first().getByRole('button', { name: /View profile/ }).click()
  const profile = page.locator('.team-profile-modal')
  await profile.waitFor()
  const layout = await profile.evaluate((modal) => {
    const box = (label) => {
      const cell = [...modal.querySelectorAll('.team-profile-body > div')].find((d) => d.querySelector('span')?.textContent === label)
      const strong = cell.querySelector('strong')
      const r = strong.getBoundingClientRect()
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, cellRight: cell.getBoundingClientRect().right, overflow: strong.scrollWidth > strong.clientWidth + 1 }
    }
    return { email: box('Email'), languages: box('Languages'), open: box('Open leads') }
  })
  const apart = (a, b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top
  check(
    'team profile: email, languages and open leads do not overlap',
    apart(layout.email, layout.languages) && apart(layout.email, layout.open) && apart(layout.languages, layout.open),
    JSON.stringify(layout),
  )
  check('team profile: the email stays inside its column', !layout.email.overflow && layout.email.right <= layout.email.cellRight + 1)
  await profile.screenshot({ path: `${OUT}/team-profile-layout.png` })
  await profile.getByRole('button', { name: 'Close', exact: true }).click()

  // --- Convert to deal: burgundy & black glow (light), burgundy & white (dark) ---
  await page.locator('.sidebar nav').getByRole('button', { name: 'Leads' }).click()
  await page.locator('.leads-table tbody tr').first().click()
  const galaxy = page.locator('.convert-deal .galaxy-btn')
  await galaxy.waitFor()
  const glow = () =>
    galaxy.evaluate((el) => {
      const cs = getComputedStyle(el)
      return {
        primary: cs.getPropertyValue('--btn-primary').trim(),
        secondary: cs.getPropertyValue('--btn-secondary').trim(),
        accent: cs.getPropertyValue('--btn-accent').trim(),
        bg: cs.backgroundColor,
      }
    })
  const light = await glow()
  check('convert to deal (light): burgundy and black glow', light.primary === '#711323' && /^#0{3}(0{3})?$/.test(light.secondary) && /^#[0-9a-f]{6}$/i.test(light.accent), JSON.stringify(light))
  check('convert to deal: the button itself keeps its dark face', light.bg === 'rgb(12, 12, 20)', light.bg)
  await galaxy.scrollIntoViewIfNeeded()
  await galaxy.hover()
  await page.waitForTimeout(400)
  await galaxy.screenshot({ path: `${OUT}/convert-deal-light.png` })
  await page.evaluate(() => (document.documentElement.dataset.desktopTheme = 'dark'))
  const dark = await glow()
  check('convert to deal (dark): burgundy and white glow', /^#f{3}(f{3})?$/i.test(dark.secondary) && dark.primary !== light.secondary && dark.primary.startsWith('#'), JSON.stringify(dark))
  await page.waitForTimeout(300)
  await galaxy.screenshot({ path: `${OUT}/convert-deal-dark.png` })
  await page.evaluate(() => (document.documentElement.dataset.desktopTheme = 'light'))

  // --- Time wheel in the task form ---
  await page.locator('.sidebar nav').getByRole('button', { name: 'Tasks' }).click()
  await page.getByRole('button', { name: /Add task/ }).first().click()
  const modal = page.locator('.task-editor')
  await modal.waitFor()
  const timeInput = modal.getByRole('combobox', { name: 'Due time' })
  await timeInput.fill('10:30 AM')
  await timeInput.press('Enter')
  await timeInput.click()
  const wheelPanel = page.getByRole('dialog', { name: 'Choose time' })
  await wheelPanel.waitFor()
  const spins = wheelPanel.getByRole('spinbutton')
  check('time wheel: hour, minute and AM/PM wheels', (await spins.count()) === 3 && (await spins.nth(0).getAttribute('aria-label')) === 'Hour')
  check('time wheel: shows the field’s time', (await spins.nth(0).getAttribute('aria-valuetext')) === '10' && (await spins.nth(1).getAttribute('aria-valuetext')) === '30' && (await spins.nth(2).getAttribute('aria-valuetext')) === 'AM')
  await page.screenshot({ path: `${OUT}/time-wheel-desktop.png` })
  await spins.nth(0).focus()
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(300)
  check('time wheel: arrow key on the hour wheel → 11:30 AM', (await timeInput.inputValue()) === '11:30 AM', await timeInput.inputValue())
  await spins.nth(2).focus()
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(300)
  check('time wheel: AM/PM wheel → 11:30 PM', (await timeInput.inputValue()) === '11:30 PM', await timeInput.inputValue())
  // Mouse wheel on the minute column: one notch later is 5 minutes later.
  const minuteBox = await spins.nth(1).boundingBox()
  await page.mouse.move(minuteBox.x + minuteBox.width / 2, minuteBox.y + minuteBox.height / 2)
  await page.mouse.wheel(0, 60)
  await page.waitForTimeout(300)
  check('time wheel: scrolling the minutes → 11:35 PM', (await timeInput.inputValue()) === '11:35 PM', await timeInput.inputValue())
  // Tapping the row below the selection picks it.
  const hourBox = await spins.nth(0).boundingBox()
  await page.mouse.click(hourBox.x + hourBox.width / 2, hourBox.y + hourBox.height / 2 + 36)
  await page.waitForTimeout(400)
  check('time wheel: tapping the next hour → 12:35 PM (stays PM)', (await timeInput.inputValue()) === '12:35 PM', await timeInput.inputValue())
  await wheelPanel.getByRole('button', { name: 'Done' }).click()
  check('time wheel: Done closes it', (await wheelPanel.count()) === 0)
  // Dark theme look.
  await page.evaluate(() => (document.documentElement.dataset.desktopTheme = 'dark'))
  await timeInput.click()
  await wheelPanel.waitFor()
  const darkWheel = await page.locator('.time-wheel').evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, ink: getComputedStyle(el).color }))
  check('time wheel (dark): dark surface, light digits', darkWheel.bg === 'rgb(21, 19, 20)' && darkWheel.ink === 'rgb(247, 244, 245)', JSON.stringify(darkWheel))
  await page.screenshot({ path: `${OUT}/time-wheel-dark.png` })
  await page.keyboard.press('Escape')
  await page.evaluate(() => (document.documentElement.dataset.desktopTheme = 'light'))
  await modal.getByRole('button', { name: 'Cancel' }).click()

  // --- Notifications: swipe left to delete ---
  const bell = page.locator('.topbar-actions .bell-ring-btn')
  await bell.click()
  const panel = page.locator('.desktop-notifications')
  await panel.waitFor()
  const rows = panel.locator('.swipe-row')
  const before = await rows.count()
  check('notifications: listed as swipe rows', before >= 2, String(before))
  check('notifications: the swipe hint is shown', await panel.getByText('Swipe a notification left to delete it.').isVisible())
  const firstTitle = await rows.first().locator('strong').innerText()
  // A short drag opens the Delete button without deleting.
  await dragLeft(page, rows.first().locator('.swipe-row__surface'), 0.3)
  await page.waitForTimeout(500)
  const deleteBtn = rows.first().getByRole('button', { name: 'Delete', exact: true })
  check('notifications: a short swipe reveals Delete', await deleteBtn.isVisible())
  await page.screenshot({ path: `${OUT}/notification-swipe-open.png` })
  check('notifications: the Delete block is burgundy', (await rows.first().locator('.swipe-row__block').evaluate((el) => getComputedStyle(el).backgroundColor)) === 'rgb(113, 19, 35)')
  await deleteBtn.click()
  await page.waitForTimeout(800)
  check('notifications: pressing Delete removes it', (await rows.count()) === before - 1, `${before} → ${await rows.count()}`)
  // A long swipe deletes straight away.
  await dragLeft(page, rows.first().locator('.swipe-row__surface'), 0.98)
  await page.waitForTimeout(900)
  check('notifications: a full swipe deletes', (await rows.count()) === before - 2, `${await rows.count()}`)
  // Keyboard: the row's toggle opens the drawer, Delete removes it.
  await rows.first().locator('.swipe-row__toggle').focus()
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(200)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(800)
  check('notifications: keyboard (← then Enter on Delete) deletes', (await rows.count()) === before - 3, `${await rows.count()}`)
  // A plain click still opens the lead.
  const clickTitle = await rows.first().locator('strong').innerText()
  await rows.first().locator('.notification-row').click()
  await page.waitForTimeout(500)
  check('notifications: a click still opens it', (await panel.count()) === 0, clickTitle)
  // Deleted ones are remembered for this person on this device. (Demo logins make
  // fresh sample reminders each time; live-insights checks a reload on MySQL.)
  const stored = await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith('svish-deleted-alerts:'))
      .flatMap((k) => JSON.parse(localStorage.getItem(k) || '[]')),
  )
  check('notifications: the deleted ones are saved on the device', stored.length === 3, stored.join(', '))
  void firstTitle
  void clickTitle
  await ctx.close()

  // ============================ PHONE (agent) ============================
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const m = await mctx.newPage()
  watch(m)
  await login(m, 'Agent')
  await m.waitForSelector('.m-bottom-nav')

  // --- Notifications page ---
  await m.locator('.bell-ring-btn').first().click()
  const list = m.locator('.m-notification-list')
  await list.waitFor()
  const mrows = list.locator('.swipe-row')
  const mBefore = await mrows.count()
  check('phone notifications: listed as swipe rows', mBefore >= 1, String(mBefore))
  if (mBefore >= 1) {
    const mTitle = await mrows.first().locator('strong').innerText()
    await dragLeft(m, mrows.first().locator('.swipe-row__surface'), 0.3)
    await m.waitForTimeout(500)
    await m.screenshot({ path: `${OUT}/notification-swipe-phone.png` })
    const mDelete = mrows.first().getByRole('button', { name: 'Delete', exact: true })
    check('phone notifications: a short swipe reveals Delete', await mDelete.isVisible())
    await mDelete.click()
    await m.waitForTimeout(800)
    check('phone notifications: Delete removes it', (await list.locator('.swipe-row', { hasText: mTitle }).count()) === 0)
  }
  await m.getByRole('button', { name: 'Back' }).click()

  // --- Time wheel in the phone's Add task sheet ---
  await m.locator('.m-bottom-nav button').nth(2).click()
  await m.waitForTimeout(400)
  await m.getByRole('button', { name: /Add task/ }).first().click()
  await m.waitForTimeout(400)
  const sheetForm = m.locator('.m-simple-form')
  const mtime = sheetForm.getByRole('combobox', { name: 'Due time' })
  check('phone: the time field opens the wheel, not the keyboard', (await mtime.getAttribute('inputmode')) === 'none')
  await mtime.click()
  const mPanel = m.getByRole('dialog', { name: 'Choose time' })
  await mPanel.waitFor()
  const mbox = await mPanel.boundingBox()
  check('phone: the wheel fits the screen', mbox && mbox.x >= 0 && mbox.x + mbox.width <= 390, JSON.stringify(mbox))
  // Drag the hour wheel up by one row (a later hour).
  const mHour = mPanel.getByRole('spinbutton', { name: 'Hour' })
  const hb = await mHour.boundingBox()
  const before12 = await mtime.inputValue()
  await m.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2)
  await m.mouse.down()
  for (let i = 1; i <= 8; i++) {
    await m.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2 - (40 * i) / 8)
    await m.waitForTimeout(30)
  }
  await m.waitForTimeout(150)
  await m.mouse.up()
  await m.waitForTimeout(500)
  check('phone: dragging the hour wheel changes the time', (await mtime.inputValue()) !== before12 && (await mtime.inputValue()) !== '', `${before12} → ${await mtime.inputValue()}`)
  await m.screenshot({ path: `${OUT}/time-wheel-phone.png` })
  await mPanel.getByRole('button', { name: 'Done' }).click()
  check('phone: Done closes the wheel', (await mPanel.count()) === 0)
  await mctx.close()

  check('no browser errors', errors.length === 0, errors.slice(0, 4).join(' | '))
  await browser.close()
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  process.exit(failed.length ? 1 : 0)
})().catch((e) => {
  console.error('TEST CRASH:', e.message.split('\n').slice(0, 8).join('\n'))
  process.exit(1)
})
