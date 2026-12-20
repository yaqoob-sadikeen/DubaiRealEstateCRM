// Automatic stage changes in the demo (calls, WhatsApp, viewings and offers move
// a lead forward; the move shows on the timeline), the switches in Settings →
// Pipeline & sources, and the Uiverse glider radio for the Settings sections.
const { BASE, OUTPUT_DIR, launchBrowser } = require('./lib.cjs')
const OUT = OUTPUT_DIR
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

const login = async (page, role, theme = 'Light') => {
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.evaluate((value) => localStorage.setItem('svish-desktop-theme', value), theme)
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.getByRole('button', { name: new RegExp(`^${role}`) }).click()
  await page.waitForSelector('.sidebar')
}
const openSettings = (page) => page.locator('.sidebar').getByRole('button', { name: /Settings/ }).click()

;(async () => {
  const browser = await launchBrowser()
  const errors = []
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  }

  // ============================ Settings sections (admin) ============================
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  watch(page)
  await login(page, 'Admin')
  await openSettings(page)
  const group = page.getByRole('radiogroup', { name: 'Settings sections' })
  await group.waitFor()
  const names = await group.getByRole('radio').evaluateAll((els) => els.map((el) => el.labels[0].innerText))
  check('settings: sections are a radio group', names.join('|') === 'General|Notifications|Calendar|Pipeline & sources|Security|WhatsApp templates|Email|Follow-ups|Lead capture|Portal listings|System health|Audit log', names.join('|'))
  const look = () =>
    page.evaluate(() => {
      const group = document.querySelector('.glider-radio')
      const glider = group.querySelector('.glider-radio-glider')
      const checked = group.querySelector('label.is-checked')
      const other = group.querySelector('label:not(.is-checked)')
      const box = (el) => el.getBoundingClientRect()
      return {
        checked: checked.innerText,
        checkedColor: getComputedStyle(checked).color,
        otherColor: getComputedStyle(other).color,
        gliderTop: Math.round(box(glider).top),
        labelTop: Math.round(box(checked).top),
        gliderH: Math.round(box(glider).height),
        labelH: Math.round(box(checked).height),
        glow: getComputedStyle(glider, '::before').backgroundColor,
        transition: getComputedStyle(glider).transitionTimingFunction,
      }
    })
  let state = await look()
  check('glider: chosen section in burgundy, others muted', state.checked === 'General' && state.checkedColor === 'rgb(113, 19, 35)' && state.otherColor !== state.checkedColor, JSON.stringify(state))
  check('glider: burgundy glow, not yellow', state.glow === 'rgb(113, 19, 35)', state.glow)
  check('glider: lines up with the chosen section', Math.abs(state.gliderTop - state.labelTop) <= 1 && Math.abs(state.gliderH - state.labelH) <= 1, JSON.stringify(state))
  check('glider: keeps the springy slide', state.transition.includes('cubic-bezier(0.37, 1.95, 0.66, 0.56)'), state.transition)

  await group.getByRole('radio', { name: 'Pipeline & sources' }).click()
  await page.waitForTimeout(700)
  state = await look()
  check('glider: slides to the clicked section', state.checked === 'Pipeline & sources' && Math.abs(state.gliderTop - state.labelTop) <= 1, JSON.stringify(state))
  check('settings: section opens', (await page.locator('.settings-head h2').innerText()) === 'Pipeline & sources')
  // Arrow keys move between sections like any radio group.
  await group.getByRole('radio', { name: 'Pipeline & sources' }).press('ArrowDown')
  await page.waitForTimeout(700)
  check('glider: arrow keys move to the next section', (await page.locator('.settings-head h2').innerText()) === 'Security' && (await look()).checked === 'Security')
  await page.screenshot({ path: `${OUT}/settings-glider-light.png`, clip: { x: 220, y: 60, width: 520, height: 560 } })

  // --- Automatic stage switches ---
  await group.getByRole('radio', { name: 'Pipeline & sources' }).click()
  const rules = page.getByRole('region', { name: 'Automatic stage changes' })
  const switches = rules.getByRole('switch')
  check('rules: five switches, all on', (await switches.count()) === 5 && (await switches.evaluateAll((els) => els.every((el) => el.getAttribute('aria-checked') === 'true'))))
  await rules.getByRole('switch', { name: 'New → Contacted' }).click()
  await rules.getByRole('status').waitFor()
  check('rules: admin turns one off', (await rules.getByRole('switch', { name: 'New → Contacted' }).getAttribute('aria-checked')) === 'false' && (await rules.getByRole('status').innerText()).includes('turned off'))
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${OUT}/settings-stage-rules.png`, fullPage: false })

  // With "New → Contacted" off, a logged WhatsApp leaves a New lead alone.
  await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()
  const addLead = async (name) => {
    await page.getByRole('button', { name: /Add lead/ }).first().click()
    await page.locator('.drawer').getByLabel('Assigned to').selectOption({ index: 1 })
    await page.getByPlaceholder('e.g. Priya Sharma').fill(name)
    await page.getByPlaceholder('Phone number').fill(`50 ${Math.floor(1000000 + Math.random() * 8999999)}`)
    await page.getByRole('button', { name: 'Add lead' }).last().click()
    const row = page.locator('.leads-table tbody tr', { hasText: name }).first()
    await row.waitFor({ timeout: 10000 })
    await row.click()
    await page.waitForSelector('.detail-header')
  }
  const logActivity = async (type, notes, result) => {
    await page.getByLabel('Activity type').selectOption({ label: type })
    if (result) await page.getByLabel('Call result').selectOption({ label: result })
    await page.locator('.add-activity textarea').fill(notes)
    await page.getByRole('button', { name: 'Add activity' }).click()
    const toast = page.locator('.desktop-toast')
    await toast.waitFor()
    const text = await toast.innerText()
    await toast.waitFor({ state: 'detached', timeout: 6000 })
    return text
  }
  const stage = () => page.getByLabel('Stage', { exact: true }).inputValue()

  await addLead('Rule Off Client')
  await logActivity('WhatsApp', 'Sent the brochure')
  check('rules off: a WhatsApp leaves the lead New', (await stage()) === 'New')
  await page.getByRole('button', { name: '‹ Back to leads' }).click()
  await openSettings(page)
  await group.getByRole('radio', { name: 'Pipeline & sources' }).click()
  await rules.getByRole('switch', { name: 'New → Contacted' }).click()
  await page.waitForFunction(() => document.querySelector('[role=switch][aria-label="New → Contacted"]')?.getAttribute('aria-checked') === 'true')

  // ============================ The lead moves forward ============================
  await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()
  await addLead('Auto Stage Client')
  check('desktop: call form has a call result', (await page.getByLabel('Call result').locator('option').allTextContents()).join('|') === 'Answered|No answer|Call back later|Wrong number|Making an offer')
  const missed = await logActivity('Call', '', 'No answer')
  check('unanswered call: stays New', (await stage()) === 'New' && !missed.includes('moved'), missed)
  const sent = await logActivity('WhatsApp', 'Sent the brochure')
  check('WhatsApp logged: moves to Contacted', sent === 'WhatsApp logged · moved to Contacted' && (await stage()) === 'Contacted', sent)
  const timeline = page.locator('.timeline-item').first()
  const first = await timeline.innerText()
  check('timeline: the move is noted by "Automatic"', first.includes('Moved to Contacted automatically: WhatsApp logged.') && first.includes('Automatic'), first)

  // A viewing booked moves it to Viewing; completed with an offer, to Negotiation.
  await page.getByRole('tab', { name: 'Viewings' }).click()
  await page.getByRole('button', { name: '+ Schedule viewing' }).click()
  await page.getByLabel('Location').fill('Marina Gate sales centre')
  await page.getByRole('button', { name: 'Schedule', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('select[aria-label="Stage"]')?.value === 'Viewing')
  check('viewing booked: moves to Viewing', (await stage()) === 'Viewing')
  // Close the WhatsApp confirmation that opens after booking.
  await page.getByRole('dialog').getByRole('button', { name: /Close|Cancel/ }).first().click()
  await page.getByRole('button', { name: 'Completed', exact: true }).click()
  await page.getByLabel('Viewing feedback').fill('Loved the view')
  await page.getByLabel('Client is making an offer').check()
  await page.getByRole('button', { name: 'Save result' }).click()
  const toast = await page.locator('.desktop-toast').innerText()
  check('offer after the viewing: moves to Negotiation', toast === 'Viewing marked completed · moved to Negotiation' && (await stage()) === 'Negotiation', toast)
  check('Won is never offered by hand', !(await page.getByLabel('Stage', { exact: true }).locator('option').allTextContents()).includes('Won'))

  // --- Convert to deal: the galaxy button (Uiverse); glow colours in demo-ui-pieces ---
  const galaxy = page.locator('.convert-deal .galaxy-btn')
  const galaxyLook = await galaxy.evaluate((el) => ({
    bg: getComputedStyle(el).backgroundColor,
    nebula: getComputedStyle(el, '::before').animationName,
    text: el.querySelector('.galaxy-btn__content').innerText,
    color: getComputedStyle(el.querySelector('.galaxy-btn__content')).color,
  }))
  check('convert to deal: galaxy button with the rotating nebula', galaxyLook.bg === 'rgb(12, 12, 20)' && galaxyLook.nebula === 'galaxy-rotate-nebula' && galaxyLook.text === 'CONVERT TO DEAL' && galaxyLook.color === 'rgb(255, 255, 255)', JSON.stringify(galaxyLook))
  await galaxy.scrollIntoViewIfNeeded()
  await galaxy.hover()
  await page.waitForTimeout(400)
  await galaxy.screenshot({ path: `${OUT}/convert-to-deal-galaxy.png` })
  await galaxy.click()
  check('convert to deal: still opens the deal form', await page.getByRole('dialog').getByRole('button', { name: 'Convert to deal' }).isVisible())
  await page.keyboard.press('Escape')

  // --- Bell: no circle behind it ---
  check('bell: no background circle', (await page.locator('.topbar-actions .bell-ring-btn').evaluate((el) => getComputedStyle(el).backgroundColor)) === 'rgba(0, 0, 0, 0)')

  // --- Task tick boxes (Uiverse): a box that draws into a green tick ---
  await page.locator('.sidebar nav button', { hasText: 'Tasks' }).click()
  // Ticking moves the task to the done group, so find it by its title.
  const taskTitle = await page.locator('.task-row:not(.done) strong').first().innerText()
  const taskRow = page.locator('.task-row', { hasText: taskTitle }).first()
  const tick = taskRow.locator('.task-tick')
  const tickBefore = await tick.evaluate((el) => {
    const path = el.querySelector('path')
    return { box: getComputedStyle(path).strokeDasharray, checked: el.querySelector('input').checked }
  })
  await tick.locator('input').click()
  await page.waitForTimeout(700)
  const tickAfter = await tick.evaluate((el) => {
    const path = el.querySelector('path')
    return { dash: getComputedStyle(path).strokeDasharray, stroke: getComputedStyle(path).stroke, checked: el.querySelector('input').checked }
  })
  check('tasks: unticked shows the box outline', !tickBefore.checked && tickBefore.box.startsWith('241'), JSON.stringify(tickBefore))
  check('tasks: ticking draws a green tick', tickAfter.checked && tickAfter.dash.startsWith('70.5') && tickAfter.stroke === 'rgb(15, 92, 67)', JSON.stringify(tickAfter))
  await taskRow.screenshot({ path: `${OUT}/task-tick-desktop.png` })
  await ctx.close()

  // ============================ Agent sees, cannot change ============================
  const agentCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const agent = await agentCtx.newPage()
  watch(agent)
  await login(agent, 'Agent', 'Dark')
  await openSettings(agent)
  await agent.getByRole('radio', { name: 'Pipeline & sources' }).click()
  const agentRules = agent.getByRole('region', { name: 'Automatic stage changes' })
  check('agent: sees the rules but cannot switch them', (await agentRules.getByRole('switch').count()) === 5 && (await agentRules.getByRole('switch').first().isDisabled()) && (await agentRules.innerText()).includes('Only the admin'))
  // The colour fades in over 0.3 s.
  await agent.waitForTimeout(500)
  const dark = await agent.evaluate(() => {
    const checked = document.querySelector('.glider-radio label.is-checked')
    const glider = document.querySelector('.glider-radio-glider')
    return { text: getComputedStyle(checked).color, glow: getComputedStyle(glider, '::before').backgroundColor }
  })
  check('glider: dark mode uses the light burgundy', dark.text === 'rgb(240, 169, 181)' && dark.glow === 'rgb(240, 169, 181)', JSON.stringify(dark))
  await agent.screenshot({ path: `${OUT}/settings-glider-dark.png`, clip: { x: 220, y: 60, width: 520, height: 360 } })
  await agentCtx.close()

  // ============================ Phone ============================
  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const phone = await phoneCtx.newPage()
  watch(phone)
  await phone.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await phone.getByRole('button', { name: /^Agent/ }).click()
  await phone.getByRole('button', { name: 'More' }).click()
  await phone.locator('.m-more-group button', { hasText: 'Automatic stages' }).click()
  const phoneRules = phone.getByRole('region', { name: 'Automatic stage changes' })
  await phoneRules.getByRole('switch').first().waitFor()
  check('phone: Automatic stages page lists the rules', (await phoneRules.getByRole('switch').count()) === 5)
  await phone.getByRole('button', { name: 'Back' }).click()
  await phone.locator('.m-bottom-nav button', { hasText: 'Tasks' }).click()
  const mTitle = await phone.locator('.m-task-group label strong').first().innerText()
  const mTick = phone.locator('.m-task-group label', { hasText: mTitle }).first().locator('.task-tick')
  await mTick.locator('input').click()
  await phone.waitForTimeout(700)
  const mTickAfter = await mTick.evaluate((el) => ({
    checked: el.querySelector('input').checked,
    stroke: getComputedStyle(el.querySelector('path')).stroke,
  }))
  check('phone tasks: the same tick box, ticked in green', mTickAfter.checked && mTickAfter.stroke === 'rgb(15, 92, 67)', JSON.stringify(mTickAfter))
  await phone.screenshot({ path: `${OUT}/task-tick-phone.png` })

  // --- Leads view switch: the glass radio (Uiverse) ---
  await phone.locator('.m-bottom-nav button', { hasText: 'Leads' }).click()
  const views = phone.getByRole('radiogroup', { name: 'Leads view' })
  check('phone leads: List / Board / Calendar is a radio group', (await views.getByRole('radio').count()) === 3 && (await views.getByRole('radio', { name: 'List' }).isChecked()))
  await views.getByRole('radio', { name: 'Board' }).click()
  await phone.waitForTimeout(700)
  const glider = await views.evaluate((el) => {
    const glider = el.querySelector('.glass-glider').getBoundingClientRect()
    const board = [...el.querySelectorAll('label')].find((l) => l.innerText === 'Board').getBoundingClientRect()
    return { left: Math.round(glider.left), boardLeft: Math.round(board.left), tone: el.querySelector('.glass-glider').dataset.tone, bg: getComputedStyle(el.querySelector('.glass-glider')).backgroundImage }
  })
  check('phone leads: the glider slides to Board in gold', Math.abs(glider.left - glider.boardLeft) <= 1 && glider.tone === '1' && glider.bg.includes('255, 204, 0'), JSON.stringify(glider))
  check('phone leads: Board view opens', await phone.locator('.m-board, .m-kanban, [class*=board]').first().isVisible())
  await phone.screenshot({ path: `${OUT}/phone-leads-glass.png`, clip: { x: 0, y: 0, width: 390, height: 300 } })
  await phone.screenshot({ path: `${OUT}/phone-stage-rules.png` })
  await phoneCtx.close()

  const relevant = errors.filter((e) => !/favicon|Failed to load resource/.test(e))
  check('no page errors', relevant.length === 0, relevant.join(' | '))
  await browser.close()
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  process.exit(failed.length ? 1 : 0)
})()
