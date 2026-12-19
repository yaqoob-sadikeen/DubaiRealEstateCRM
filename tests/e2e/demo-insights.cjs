// Time in each stage (Reports), the hot lead score (leads list, lead page, My day),
// merging a duplicate lead, and monthly targets with a leaderboard, on desktop and
// on the phone, in the browser-only demo.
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
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  watch(page)
  await login(page, 'Manager')
  await page.waitForSelector('.sidebar')

  // --- Targets & leaderboard on the dashboard ---
  const targets = page.getByRole('region', { name: 'Targets & leaderboard' })
  await targets.waitFor()
  const board = targets.getByRole('list', { name: 'Leaderboard' }).locator('.target-row')
  check('dashboard: leaderboard lists the team with ranks', (await board.count()) >= 2 && (await board.first().innerText()).includes('1'), String(await board.count()))
  const firstText = await board.first().innerText()
  check('dashboard: progress for deals, viewings and commission', ['Deals', 'Viewings', 'Commission booked'].every((t) => firstText.includes(t)), firstText.slice(0, 160))
  await targets.getByRole('button', { name: 'Set targets' }).click()
  const editor = page.getByRole('dialog', { name: 'Set targets' })
  const dealsInputs = editor.getByRole('textbox', { name: /^Deals target for / })
  check('targets: a manager sets targets for their agents only', (await dealsInputs.count()) >= 1 && !(await editor.innerText()).includes('Manager\n'), String(await dealsInputs.count()))
  const agentName = (await dealsInputs.first().getAttribute('aria-label')).replace('Deals target for ', '')
  await dealsInputs.first().fill('7')
  await editor.getByRole('textbox', { name: `Commission booked target for ${agentName}` }).fill('500000')
  await editor.getByRole('button', { name: 'Save targets' }).click()
  await editor.waitFor({ state: 'detached' })
  const agentRow = targets.locator('.target-row', { hasText: agentName })
  const agentText = await agentRow.innerText()
  check('targets: saved targets show on the leaderboard', agentText.includes('/ 7') && agentText.includes('500K AED'), agentText.replace(/\n/g, ' | '))
  await targets.screenshot({ path: `${OUT}/targets-desktop.png` })

  // --- Hot lead score in the leads list ---
  await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()
  check('leads: sorted hottest first by default', (await page.getByLabel('Sort leads').inputValue()) === 'hot')
  const scores = await page.locator('.leads-table tbody tr').evaluateAll((rows) =>
    rows.map((row) => Number((row.querySelector('.lead-score')?.textContent || '-1').replace(/\D/g, '') || -1)),
  )
  const sortedDesc = scores.every((value, i) => i === 0 || scores[i - 1] >= value)
  check('leads: scores run from hottest down', scores.length > 5 && sortedDesc && scores[0] > 0, scores.slice(0, 10).join(','))
  const firstBadge = page.locator('.leads-table tbody tr').first().locator('.lead-score')
  check('leads: badge explains the score', /^(Hot|Warm|Cold) lead, score \d+: .+Stage/i.test((await firstBadge.getAttribute('aria-label')) || '') || ((await firstBadge.getAttribute('aria-label')) || '').includes('stage'), await firstBadge.getAttribute('aria-label'))
  await page.getByLabel('Sort leads').selectOption('newest')
  check('leads: can sort newest first instead', (await page.getByLabel('Sort leads').inputValue()) === 'newest')
  await page.getByLabel('Sort leads').selectOption('hot')

  // --- Merge a duplicate ---
  const original = page.locator('.leads-table tbody tr').first()
  const originalName = (await original.locator('.name-cell strong').innerText()).trim()
  const originalPhone = (await original.locator('td').nth(3).innerText()).trim()
  const before = await page.locator('.leads-table tbody tr').count()
  await page.getByRole('button', { name: /Add lead/ }).first().click()
  await page.getByPlaceholder('e.g. Priya Sharma').fill('Duplicate Of Top Lead')
  await page.getByPlaceholder('Phone number').fill(originalPhone.replace(/^\+\d+\s*/, ''))
  await page.locator('.field', { hasText: 'Budget max' }).locator('input').fill('900000')
  await page.getByRole('button', { name: 'Add lead' }).last().click()
  await page.locator('.leads-table tbody tr', { hasText: 'Duplicate Of Top Lead' }).first().waitFor({ timeout: 10000 })
  await page.locator('.leads-table tbody tr', { hasText: originalName }).first().click()
  await page.waitForSelector('.detail-header')
  check('lead page: shows the score with its reasons', /(Hot|Warm|Cold) \d+/.test(await page.locator('.detail-meta .lead-score').innerText()))
  const dupes = page.getByRole('region', { name: 'Possible duplicates' })
  await dupes.waitFor({ timeout: 5000 })
  check('lead page: the duplicate is spotted by phone', (await dupes.innerText()).includes('Duplicate Of Top Lead') && (await dupes.innerText()).includes('Same phone number'), (await dupes.innerText()).replace(/\n/g, ' | '))
  await dupes.getByRole('button', { name: 'Merge Duplicate Of Top Lead into this lead' }).click()
  const confirm = page.getByRole('dialog', { name: 'Merge duplicate lead' })
  check('merge: explains what happens first', (await confirm.innerText()).includes('archived, not deleted'))
  await page.screenshot({ path: `${OUT}/merge-dialog.png` })
  await confirm.getByRole('button', { name: 'Merge leads' }).click()
  await confirm.waitFor({ state: 'detached' })
  check('merge: toast confirms', (await page.locator('.desktop-toast').innerText()).includes(`merged into ${originalName}`))
  check('merge: no more duplicate notice', (await page.getByRole('region', { name: 'Possible duplicates' }).count()) === 0)
  await page.locator('.timeline-item', { hasText: 'Merged with the duplicate lead Duplicate Of Top Lead' }).first().waitFor({ timeout: 5000 })
  check('merge: timeline notes the merge', true)
  await page.getByRole('button', { name: '‹ Back to leads' }).click()
  check('merge: the duplicate leaves the list', (await page.locator('.leads-table tbody tr', { hasText: 'Duplicate Of Top Lead' }).count()) === 0 && (await page.locator('.leads-table tbody tr').count()) === before)

  // --- Time in each stage (Reports) ---
  await page.locator('.sidebar nav button', { hasText: 'Reports' }).click()
  await page.getByRole('radio', { name: 'All time' }).click()
  const stageTime = page.locator('section', { has: page.getByRole('heading', { name: 'Time in each stage' }) })
  await stageTime.waitFor()
  const stText = await stageTime.innerText()
  check('reports: time in each stage per stage', ['New', 'Contacted', 'Qualified', 'Viewing', 'Negotiation', 'Average', 'Waiting now', 'Stuck'].every((t) => stText.includes(t)), stText.slice(0, 200))
  check('reports: viewing → deal conversion', /Viewing → deal\s*\n?\s*(\d+%|—)/.test(stText))
  check('reports: where leads stall, or all clear', stText.includes('on average before moving on') || stText.includes('have been in') || stText.includes('has been in') || stText.includes('No stage is holding leads up'))
  check('reports: average days per stage by agent', stText.includes('By agent: average days per stage'))
  await stageTime.screenshot({ path: `${OUT}/stage-time-desktop.png` })
  await ctx.close()

  // ============================ PHONE (agent) ============================
  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const phone = await phoneCtx.newPage()
  watch(phone)
  await phone.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await phone.getByRole('button', { name: /^Agent/ }).click()
  await phone.waitForSelector('.m-bottom-nav')
  const mine = phone.getByRole('region', { name: 'Your targets' })
  await mine.waitFor()
  const mineText = await mine.innerText()
  check('phone home: the agent sees their own targets only', (await mine.locator('.target-row').count()) === 1 && mineText.includes('(you)') && !mineText.includes('Set targets'), mineText.replace(/\n/g, ' | ').slice(0, 200))
  await mine.screenshot({ path: `${OUT}/targets-phone.png` })

  await phone.locator('.m-bottom-nav button', { hasText: 'Leads' }).click()
  check('phone leads: sorted hottest first', (await phone.getByLabel('Sort leads').inputValue()) === 'hot')
  const mScores = await phone.locator('.m-lead-card').evaluateAll((cards) =>
    cards.map((card) => Number((card.querySelector('.lead-score')?.textContent || '-1').replace(/\D/g, '') || -1)),
  )
  check('phone leads: score badges, hottest on top', mScores.length > 3 && mScores.every((v, i) => i === 0 || mScores[i - 1] >= v) && mScores[0] > 0, mScores.join(','))
  await phone.screenshot({ path: `${OUT}/phone-leads-scores.png` })
  await phone.locator('.m-lead-card').first().click()
  const scoreCard = phone.getByRole('region', { name: 'Lead score' })
  await scoreCard.waitFor()
  check('phone lead page: score card with the reasons', /(Hot|Warm|Cold) \d+/.test(await scoreCard.innerText()) && (await scoreCard.innerText()).includes('stage'))
  await phone.getByRole('button', { name: 'Back' }).first().click()

  await phone.locator('.m-bottom-nav button', { hasText: 'More' }).click()
  await phone.locator('.m-more-group button', { hasText: 'Reports' }).click()
  await phone.getByRole('radio', { name: 'All time' }).click()
  const mStage = phone.locator('section', { has: phone.getByRole('heading', { name: 'Time in each stage' }) })
  await mStage.waitFor()
  check('phone reports: time in each stage', (await mStage.innerText()).includes('Viewing → deal') && (await mStage.innerText()).includes('Your leads: average days per stage'))
  await phoneCtx.close()

  const relevant = errors.filter((e) => !/favicon|Failed to load resource/.test(e))
  check('no page errors', relevant.length === 0, relevant.join(' | '))
  await browser.close()
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  process.exit(failed.length ? 1 : 0)
})()
