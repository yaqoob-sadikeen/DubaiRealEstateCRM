// The pages round in the browser-only demo: My day and Hot leads on the desktop
// dashboard, the desktop Calendar page, Reports with custom dates, comparisons and
// the Excel download, and the in-app "Are you sure?" dialog (desktop and phone).
const fs = require('fs')
const { BASE, OUTPUT_DIR, launchBrowser } = require('./lib.cjs')
const OUT = OUTPUT_DIR
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

const login = async (page, role, theme = 'Light') => {
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.evaluate((value) => {
    localStorage.setItem('svish-desktop-theme', value)
    localStorage.setItem('svish-theme', value)
    localStorage.removeItem('svish-text-size')
  }, theme)
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.getByRole('button', { name: new RegExp(`^${role}`) }).click()
}
const pageReady = (page) =>
  page.waitForFunction(() => !document.querySelector('[aria-label="Loading page"]'), null, { timeout: 20000 })

;(async () => {
  const browser = await launchBrowser()
  const errors = []
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()))
  }

  // ============================ DESKTOP (admin) ============================
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  const page = await ctx.newPage()
  watch(page)
  await login(page, 'Admin')
  await page.waitForSelector('.sidebar')
  const nav = async (name) => {
    await page.locator('.sidebar nav').getByRole('button', { name, exact: true }).click()
    await pageReady(page)
  }

  // --- Dashboard: My day and Hot leads ---
  const day = page.getByRole('region', { name: 'My day' })
  await day.waitFor()
  check('dashboard: My day panel', await day.isVisible())
  check('dashboard: the old "Follow-ups due today" panel is gone', (await page.getByRole('heading', { name: 'Follow-ups due today' }).count()) === 0)
  const rowsMine = await day.locator('.dash-day__row').count()
  await day.getByRole('radio', { name: 'Everyone' }).click()
  const rowsAll = await day.locator('.dash-day__row').count()
  check('dashboard: Everyone shows the team’s day', rowsAll >= rowsMine && rowsAll > 0, `${rowsMine} → ${rowsAll}`)
  const groups = await day.locator('.dash-day__group h3').allInnerTexts()
  check('dashboard: My day has its groups', groups.length > 0, groups.join(' | '))
  const hot = page.getByRole('region', { name: 'Hot leads' })
  check('dashboard: Hot leads panel', await hot.isVisible())
  const hotRows = hot.locator('.hot-leads__row')
  check('dashboard: Hot leads lists scored leads', (await hotRows.count()) > 0 && (await hot.locator('.lead-score').count()) > 0)
  await page.screenshot({ path: `${OUT}/dashboard-my-day.png` })
  const tick = day.getByRole('button', { name: /^Mark “.*” done$/ }).first()
  if (await tick.count()) {
    const label = await tick.getAttribute('aria-label')
    await tick.click()
    await page.locator('.desktop-toast').waitFor()
    check('dashboard: ticking a task in My day marks it done', /done/.test(await page.locator('.desktop-toast').innerText()), label)
    check('dashboard: the ticked task leaves My day', (await day.getByRole('button', { name: label }).count()) === 0)
  } else check('dashboard: My day has a task to tick in the demo', false)
  if (await hotRows.count()) {
    const name = (await hotRows.first().locator('strong').innerText()).trim()
    await hotRows.first().click()
    await page.waitForSelector('.detail-header')
    check('dashboard: a hot lead opens its page', (await page.locator('.detail-header').innerText()).includes(name), name)
  }

  // --- Calendar ---
  await nav('Calendar')
  check('calendar: page opens from the sidebar', await page.getByRole('heading', { name: 'Calendar', level: 1 }).isVisible())
  const days = page.locator('.cal-day')
  check('calendar: shows Monday to Sunday', (await days.count()) === 7 && /^Mon/i.test(await days.first().locator('header').innerText()))
  check('calendar: today is marked in words', (await page.locator('.cal-day.is-today header em').innerText()) === 'Today')
  check('calendar: This week is disabled on this week', await page.getByRole('button', { name: 'This week' }).isDisabled())
  await page.getByRole('radio', { name: 'Everyone' }).click()
  const items = page.locator('.cal-item')
  const weekItems = await items.count()
  check('calendar: the demo week has viewings, tasks or follow-ups', weekItems > 0, String(weekItems))
  const title = await page.locator('#cal-week-title').innerText()
  await page.getByRole('button', { name: 'Next week' }).click()
  const nextTitle = await page.locator('#cal-week-title').innerText()
  check('calendar: Next week moves on', nextTitle !== title, `${title} → ${nextTitle}`)
  await page.getByRole('button', { name: 'This week' }).click()
  check('calendar: This week comes back', (await page.locator('#cal-week-title').innerText()) === title)
  const viewingItems = await page.locator('.cal-item--viewing').count()
  await page.locator('.cal-chip', { hasText: 'Viewings' }).locator('input').uncheck()
  check('calendar: unticking Viewings hides them', (await page.locator('.cal-item--viewing').count()) === 0, `${viewingItems} before`)
  await page.locator('.cal-chip', { hasText: 'Viewings' }).locator('input').check()
  check('calendar: each item names its kind in words', (await page.locator('.cal-item__kind').first().innerText()).length > 0)
  await page.screenshot({ path: `${OUT}/calendar-week.png` })
  const withLead = page.locator('.cal-item:not(:disabled)').filter({ hasNot: page.locator('.cal-item--task') }).first()
  if (await withLead.count()) {
    await withLead.click()
    await page.waitForSelector('.detail-header', { timeout: 10000 }).catch(() => {})
    check('calendar: an item opens its lead', await page.locator('.detail-header').isVisible())
  }

  // --- Reports ---
  await nav('Reports')
  const tiles = page.locator('.report-change')
  await page.getByRole('radio', { name: 'This month' }).waitFor()
  check('reports: headline figures compare with the period before', (await tiles.count()) > 0, await tiles.first().innerText().catch(() => ''))
  check('reports: the comparison is in words for screen readers', /compared with/.test((await tiles.first().getAttribute('aria-label')) || ''))
  await page.getByRole('radio', { name: 'Custom dates' }).click()
  const from = page.getByLabel('From', { exact: true })
  const to = page.getByLabel('To', { exact: true })
  check('reports: custom dates have From and To', (await from.isVisible()) && (await to.isVisible()))
  await from.fill('2026-12-15')
  await to.fill('2026-12-01')
  check('reports: a reversed range is explained', /on or before/.test(await page.getByRole('alert').first().innerText().catch(() => '')))
  check('reports: no download for a reversed range', await page.getByRole('button', { name: 'Download Excel' }).isDisabled())
  await from.fill('2026-11-01')
  await to.fill('2026-12-20')
  const note = await page.locator('p', { hasText: 'compared with' }).first().innerText()
  check('reports: custom dates show their range and comparison', /1 Nov – 20 Dec 2026, compared with/.test(note), note.slice(0, 80))
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Excel' }).click()])
  const file = `${OUT}/report.xlsx`
  await download.saveAs(file)
  const bytes = fs.readFileSync(file)
  check('reports: Excel file downloads with the dates in its name', download.suggestedFilename() === 'svish-report-2026-11-01-to-2026-12-20.xlsx', download.suggestedFilename())
  check('reports: the download is a real workbook', bytes[0] === 0x50 && bytes[1] === 0x4b && bytes.length > 1000)
  check('reports: Print or save as PDF on desktop', await page.getByRole('button', { name: 'Print or save as PDF' }).isVisible())
  await page.emulateMedia({ media: 'print' })
  const printView = await page.evaluate(() => ({
    sidebar: getComputedStyle(document.querySelector('.sidebar')).visibility,
    report: getComputedStyle(document.querySelector('.print-report')).visibility,
    buttons: getComputedStyle(document.querySelector('.print-report .no-print')).display,
  }))
  check('reports: printing shows only the report', printView.sidebar === 'hidden' && printView.report === 'visible' && printView.buttons === 'none', JSON.stringify(printView))
  await page.screenshot({ path: `${OUT}/reports-print.png`, fullPage: true })
  await page.emulateMedia({ media: 'screen' })
  await page.getByRole('radio', { name: 'This month' }).click()
  await page.screenshot({ path: `${OUT}/reports-compare.png` })

  // --- "Are you sure?" dialog ---
  await nav('Leads')
  await page.locator('.leads-table tbody tr').first().click()
  await page.waitForSelector('.detail-header')
  const leadName = (await page.locator('.detail-header h1').first().innerText()).trim()
  await page.locator('.danger-zone').getByRole('button', { name: 'Archive lead' }).click()
  const confirm = page.getByRole('alertdialog')
  await confirm.waitFor()
  check('dialog: archiving asks in the app, not a browser box', (await confirm.getByRole('heading').innerText()).startsWith('Archive'), await confirm.getByRole('heading').innerText())
  check('dialog: the button says what it does', await confirm.getByRole('button', { name: 'Archive', exact: true }).isVisible())
  check('dialog: starts on Cancel', (await page.evaluate(() => document.activeElement?.textContent)) === 'Cancel')
  await page.keyboard.press('Tab')
  const second = await page.evaluate(() => document.activeElement?.textContent)
  await page.keyboard.press('Tab')
  const third = await page.evaluate(() => document.activeElement?.textContent)
  check('dialog: Tab stays inside', second === 'Archive' && third === 'Cancel', `${second} → ${third}`)
  await page.screenshot({ path: `${OUT}/confirm-desktop.png` })
  await page.keyboard.press('Escape')
  await confirm.waitFor({ state: 'detached' })
  check('dialog: Escape cancels and the lead stays', await page.locator('.detail-header').isVisible())
  check('dialog: focus goes back to the button', (await page.evaluate(() => document.activeElement?.textContent?.trim())) === 'Archive lead')
  await page.locator('.danger-zone').getByRole('button', { name: 'Archive lead' }).click()
  await confirm.getByRole('button', { name: 'Archive', exact: true }).click()
  await page.locator('.leads-table').waitFor()
  check('dialog: confirming archives the lead', (await page.locator('.leads-table tbody tr', { hasText: leadName }).count()) === 0, leadName)
  await ctx.close()

  // ============================ DESKTOP dark ============================
  const darkCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const dark = await darkCtx.newPage()
  watch(dark)
  await login(dark, 'Manager', 'Dark')
  await dark.waitForSelector('.sidebar')
  await dark.getByRole('region', { name: 'My day' }).waitFor()
  await dark.screenshot({ path: `${OUT}/dashboard-my-day-dark.png` })
  await dark.locator('.sidebar nav').getByRole('button', { name: 'Calendar', exact: true }).click()
  await pageReady(dark)
  await dark.locator('.cal-week').waitFor()
  await dark.screenshot({ path: `${OUT}/calendar-week-dark.png` })
  await dark.locator('.sidebar nav').getByRole('button', { name: 'Properties', exact: true }).click()
  await pageReady(dark)
  const card = dark.locator('main .grid > button').first()
  await card.waitFor()
  await card.click()
  await dark.getByRole('button', { name: 'Edit property' }).click()
  {
    const del = dark.getByRole('button', { name: 'Delete', exact: true })
    {
      await del.click()
      const box = dark.getByRole('alertdialog')
      await box.waitFor()
      await dark.screenshot({ path: `${OUT}/confirm-desktop-dark.png` })
      const colours = await box.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, text: getComputedStyle(el.querySelector('h2')).color }))
      check('dialog (dark): dark box with light text', colours.bg !== 'rgb(255, 255, 255)' && colours.text !== 'rgb(23, 23, 25)', JSON.stringify(colours))
      check('dialog: deleting a property names it', (await box.getByRole('button', { name: 'Delete property' }).count()) === 1)
      await box.getByRole('button', { name: 'Cancel' }).click()
    }
  }
  await darkCtx.close()

  // ============================ PHONE (agent) ============================
  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, acceptDownloads: true })
  const phone = await phoneCtx.newPage()
  watch(phone)
  await login(phone, 'Manager', 'Dark')
  await phone.waitForSelector('.m-bottom-nav')
  await phone.getByRole('button', { name: 'Leads' }).click()
  await phone.locator('.m-lead-card').first().click()
  const archive = phone.getByRole('button', { name: 'Archive lead' })
  await archive.scrollIntoViewIfNeeded()
  await archive.click()
  const mConfirm = phone.getByRole('alertdialog')
  await mConfirm.waitFor()
  check('phone: archiving asks in the app', await mConfirm.isVisible())
  check('phone: the dialog sits inside the phone app (its colours)', await mConfirm.evaluate((el) => Boolean(el.closest('.mobile-app'))))
  await phone.screenshot({ path: `${OUT}/confirm-phone-dark.png` })
  await mConfirm.getByRole('button', { name: 'Cancel' }).click()
  await mConfirm.waitFor({ state: 'detached' })
  check('phone: Cancel keeps the lead', await archive.isVisible())
  await phone.getByRole('button', { name: /Back/ }).first().click()
  await phone.locator('.m-bottom-nav button', { hasText: 'More' }).click()
  await phone.locator('.m-more-page').getByRole('button', { name: 'Reports' }).click()
  await phone.getByRole('radio', { name: 'Custom dates' }).waitFor({ timeout: 15000 })
  check('phone: Reports has custom dates and the Excel download', await phone.getByRole('button', { name: 'Download Excel' }).isVisible())
  check('phone: no print button on phones', !(await phone.getByRole('button', { name: 'Print or save as PDF' }).isVisible()))
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  check('phone: Reports fits the screen', overflow <= 1, `${overflow}px`)
  await phoneCtx.close()

  await browser.close()
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
  const failed = results.filter((item) => !item.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  process.exit(failed.length ? 1 : 0)
})().catch((error) => {
  console.error(error)
  process.exit(1)
})
