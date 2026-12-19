// Phone: home-screen shortcuts, "My day", "How did the call go?" after a call,
// and reading an ID's machine-readable lines on the device for KYC (real OCR,
// against the production build so the security policy is part of the test).
const { BASE, OUTPUT_DIR, launchBrowser } = require('./lib.cjs')
const OUT = OUTPUT_DIR
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

// ICAO 9303 check digit, to build valid test documents.
const checkDigit = (text) =>
  String(
    [...text].reduce((sum, c, i) => {
      const v = c >= '0' && c <= '9' ? +c : c >= 'A' && c <= 'Z' ? c.charCodeAt(0) - 55 : 0
      return sum + v * [7, 3, 1][i % 3]
    }, 0) % 10,
  )
const emiratesIdLines = () => {
  const card = '123456789'
  const eid = '784199012345671'
  const l1 = `ILARE${card}${checkDigit(card)}${eid}`
  const dob = '900315'
  const exp = '290101'
  const filler = '<<<<<<<<<<<'
  const l2 = `${dob}${checkDigit(dob)}F${exp}${checkDigit(exp)}IND${filler}`
  const composite = checkDigit(`${card}${checkDigit(card)}${eid}${dob}${checkDigit(dob)}${exp}${checkDigit(exp)}${filler}`)
  return [l1, l2 + composite, 'SHARMA<<PRIYA<<<<<<<<<<<<<<<<<']
}
const PASSPORT = ['P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<', 'L898902C36UTO7408122F1204159ZE184226B<<<<<10']

/** A photo-like PNG of an ID with its MRZ printed at the bottom. */
const idPhoto = (page, title, lines) =>
  page.evaluate(
    ([title, lines]) => {
      const wide = lines[0].length > 30
      const c = document.createElement('canvas')
      c.width = wide ? 1500 : 1100
      c.height = 720
      const g = c.getContext('2d')
      g.fillStyle = '#efe9dc'
      g.fillRect(0, 0, c.width, c.height)
      g.fillStyle = '#2b2b2b'
      g.font = 'bold 40px Arial, sans-serif'
      g.fillText(title, 60, 90)
      g.font = '26px Arial, sans-serif'
      g.fillText('Specimen for testing', 60, 140)
      g.font = 'bold 40px "Courier New", Courier, monospace'
      lines.forEach((line, i) => g.fillText(line, 50, 520 + i * 62))
      return c.toDataURL('image/png').split(',')[1]
    },
    [title, lines],
  )

;(async () => {
  const browser = await launchBrowser()
  const errors = []
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()))
  }
  const phone = () => browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  // ================= Shortcuts =================
  const manifest = await (await fetch(`${BASE}/manifest.webmanifest`)).json()
  check(
    'manifest has My day, Add lead, Log a call and Tasks shortcuts',
    JSON.stringify((manifest.shortcuts || []).map((s) => s.url)) ===
      JSON.stringify(['/?open=my-day', '/?open=add-lead', '/?open=log-call', '/?open=tasks']),
  )
  let ctx = await phone()
  let m = await ctx.newPage()
  watch(m)
  await m.goto(`${BASE}/?open=add-lead`, { waitUntil: 'networkidle', timeout: 180000 })
  await m.getByRole('button', { name: /^Agent/ }).click()
  await m.getByRole('dialog', { name: 'Quick lead capture' }).waitFor({ timeout: 20000 })
  check('"Add lead" shortcut opens the lead form after sign-in', true)
  check('shortcut is removed from the address bar', !m.url().includes('open='), m.url())
  await m.getByRole('dialog', { name: 'Quick lead capture' }).getByRole('button', { name: 'Close' }).click()
  await ctx.close()

  ctx = await phone()
  m = await ctx.newPage()
  watch(m)
  await m.goto(`${BASE}/?open=tasks`, { waitUntil: 'networkidle', timeout: 180000 })
  await m.getByRole('button', { name: /^Agent/ }).click()
  await m.locator('.m-topbar h1', { hasText: 'My tasks' }).waitFor({ timeout: 20000 })
  check('"Tasks" shortcut opens My tasks', true)
  await m.locator('.m-bottom-nav button', { hasText: 'Home' }).click()

  // ================= My day (agent) =================
  const day = m.locator('.m-my-day')
  await day.waitFor()
  const heading = await day.locator('h2').innerText()
  check('My day greets the agent by first name', /^Good (morning|afternoon|evening), Kavindi$/.test(heading), heading)
  check('agents have no Mine/Everyone switch', (await day.locator('.m-day-scope').count()) === 0)
  const groups = await day.locator('.m-day-group h3').allInnerTexts()
  const rows = day.locator('.m-day-row')
  check('My day lists overdue, today or new leads', groups.length > 0 && (await rows.count()) > 0, groups.join(' | ').replace(/\n/g, ' '))
  const box = await rows.first().boundingBox()
  check('rows fit the phone width', box.x >= 0 && box.x + box.width <= 390, `${Math.round(box.x)}+${Math.round(box.width)}`)
  await m.screenshot({ path: `${OUT}/mobile-my-day.png`, fullPage: false })
  await ctx.close()

  // The admin's "Everyone" day has plenty of leads to call.
  ctx = await phone()
  m = await ctx.newPage()
  watch(m)
  await m.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await m.getByRole('button', { name: /^Admin/ }).click()
  await m.locator('.m-my-day').getByRole('radio', { name: 'Everyone' }).click()
  const callRows = m.locator('.m-my-day .m-day-row:has(a[href^="tel:"])')
  check(
    'lead rows have Call and WhatsApp buttons',
    (await callRows.count()) > 0 && (await m.locator('.m-my-day .m-day-row a[href^="https://wa.me/"]').count()) === (await callRows.count()),
    `${await callRows.count()} rows`,
  )
  await m.screenshot({ path: `${OUT}/mobile-my-day-everyone.png`, fullPage: false })

  // ================= How did the call go? =================
  // The dialler can't open in the test browser: stop the tel: navigation, keep the app's own click handler.
  await m.evaluate(() =>
    document.addEventListener('click', (e) => e.target.closest?.('a[href^="tel:"]') && e.preventDefault(), true),
  )
  const setVisibility = (state) =>
    m.evaluate((s) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s })
      document.dispatchEvent(new Event('visibilitychange'))
    }, state)
  const sheet = m.getByRole('dialog', { name: 'How did the call go?' })

  const firstCall = callRows.first()
  const callee = (await firstCall.locator('.m-day-main strong').innerText()).trim()
  await setVisibility('visible')
  await firstCall.locator('a[href^="tel:"]').click()
  await setVisibility('visible')
  await m.waitForTimeout(400)
  check('no question if the dialler never opened', (await sheet.count()) === 0)

  await setVisibility('hidden')
  await setVisibility('visible')
  await sheet.waitFor({ timeout: 5000 })
  check('coming back from the call asks how it went', (await sheet.innerText()).includes(callee), callee)
  const outcomes = await sheet.getByRole('radiogroup', { name: 'Call outcome' }).getByRole('radio').allInnerTexts()
  check('one-tap outcomes', outcomes.join('|') === 'Answered|No answer|Call back later|Wrong number|Making an offer', outcomes.join('|'))
  await sheet.getByRole('button', { name: 'Save call' }).click()
  check('an outcome is required', (await sheet.innerText()).includes('Choose how the call went.'))
  await sheet.getByRole('radio', { name: 'Wrong number' }).click()
  check('"Wrong number" suggests no follow-up', (await sheet.locator('.m-followup-chips button.active').innerText()) === 'No follow-up')
  await sheet.getByRole('radio', { name: 'No answer' }).click()
  check('"No answer" suggests tomorrow', (await sheet.locator('.m-followup-chips button.active').innerText()) === 'Tomorrow')
  await sheet.getByPlaceholder(/What did you talk about/).fill('Left a voicemail about JVC')
  await m.screenshot({ path: `${OUT}/mobile-call-outcome.png` })
  await sheet.getByRole('button', { name: 'Save call' }).click()
  await m.locator('.m-toast', { hasText: `Call logged for ${callee}` }).waitFor({ timeout: 10000 })
  check('call saved', (await sheet.count()) === 0)
  check('nothing left to ask about', (await m.evaluate(() => localStorage.getItem('svish-pending-call'))) === null)
  await setVisibility('hidden')
  await setVisibility('visible')
  await m.waitForTimeout(300)
  check('asked only once', (await sheet.count()) === 0)

  // The call is in the lead's timeline with its outcome and note.
  await m.locator('.m-my-day .m-day-main', { hasText: callee }).first().click().catch(async () => {
    await m.locator('.m-bottom-nav button', { hasText: 'Leads' }).click()
    await m.locator('.m-lead-card', { hasText: callee }).first().click()
  })
  await m.getByRole('tab', { name: 'Timeline' }).click()
  const timeline = m.locator('.m-mobile-timeline')
  await timeline.getByText('No answer — Left a voicemail about JVC').waitFor({ timeout: 10000 })
  check('timeline shows "No answer — note"', true)

  // Skip: closes and forgets the call.
  await m.locator('.m-detail-contact a[href^="tel:"]').click()
  await setVisibility('hidden')
  await setVisibility('visible')
  await sheet.waitFor({ timeout: 5000 })
  check('asked from the lead page too', true)
  await sheet.getByRole('button', { name: 'Skip' }).click()
  check('Skip closes the question', (await sheet.count()) === 0 && (await m.evaluate(() => localStorage.getItem('svish-pending-call'))) === null)

  // The phone closed the app during the call: ask when it starts again.
  await m.locator('.m-detail-contact a[href^="tel:"]').click()
  await m.evaluate(() => {
    const call = JSON.parse(localStorage.getItem('svish-pending-call'))
    call.startedAt -= 60_000
    localStorage.setItem('svish-pending-call', JSON.stringify(call))
  })
  await m.reload({ waitUntil: 'networkidle' })
  const adminLogin = m.getByRole('button', { name: /^Admin/ })
  if (await adminLogin.isVisible().catch(() => false)) await adminLogin.click()
  await sheet.waitFor({ timeout: 20000 })
  check('asks after the app restarts', (await sheet.innerText()).includes(callee))
  await sheet.getByRole('button', { name: 'Skip' }).click()
  await ctx.close()

  // ================= My day (manager) =================
  ctx = await phone()
  m = await ctx.newPage()
  watch(m)
  await m.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await m.getByRole('button', { name: /^Manager/ }).click()
  const mday = m.locator('.m-my-day')
  await mday.waitFor()
  const mine = mday.getByRole('radio', { name: 'Mine' })
  check('managers start on their own day', (await mine.getAttribute('aria-checked')) === 'true')
  const mineCount = await mday.locator('.m-day-row').count()
  await mday.getByRole('radio', { name: 'Everyone' }).click()
  const allCount = await mday.locator('.m-day-row').count()
  const emptyText = await mday.locator('.m-day-empty').count()
  check('"Everyone" shows the team’s day', allCount >= mineCount && (allCount > 0 || emptyText > 0), `${mineCount} → ${allCount}`)
  await ctx.close()

  // ================= Scan an ID for KYC =================
  ctx = await phone()
  m = await ctx.newPage()
  watch(m)
  await m.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await m.getByRole('button', { name: /^Agent/ }).click()
  await m.locator('.m-bottom-nav button', { hasText: 'Leads' }).click()
  await m.locator('.m-lead-card').first().click()
  const kyc = m.locator('.m-info', { hasText: 'Compliance (KYC)' })
  await kyc.getByRole('button', { name: 'Scan ID' }).waitFor({ timeout: 20000 })

  const scan = async (name, title, lines) => {
    const png = await idPhoto(m, title, lines)
    const section = kyc.getByRole('region', { name: 'ID document' })
    const before = Number(await section.getAttribute('data-scans'))
    const started = Date.now()
    await kyc.getByLabel('ID photo').setInputFiles({ name, mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
    await m.waitForFunction(
      ([el, n]) => Number(el.getAttribute('data-scans')) > n,
      [await section.elementHandle(), before],
      { timeout: 180000 },
    )
    return { text: await kyc.innerText(), seconds: Math.round((Date.now() - started) / 1000) }
  }
  const values = () =>
    Promise.all(['ID type', 'ID number', 'Expiry date', 'Date of birth', 'Nationality on ID'].map((l) => kyc.getByLabel(l).inputValue()))

  const eid = await scan('emirates-id.png', 'UNITED ARAB EMIRATES', emiratesIdLines())
  check('Emirates ID read on the phone, check digits matched', eid.text.includes('every check digit matched'), `${eid.seconds}s`)
  const eidValues = await values()
  check(
    'Emirates ID fills type, 784 number, expiry, birth date and nationality',
    JSON.stringify(eidValues) === JSON.stringify(['emirates-id', '784-1990-1234567-1', '2029-01-01', '1990-03-15', 'IND']),
    eidValues.join(' | '),
  )
  check('asks to compare with the original', eid.text.includes('Compare with the original'))
  const idSection = kyc.getByRole('region', { name: 'ID document' })
  await idSection.evaluate((el) => window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 260 }))
  await m.screenshot({ path: `${OUT}/mobile-kyc-scan.png` })

  const passport = await scan('passport.png', 'PASSPORT', PASSPORT)
  const passportValues = await values()
  check(
    'passport photo page read (ICAO specimen)',
    passport.text.includes('every check digit matched') &&
      // L and 1 share a check digit in the first place, so OCR may give either.
      ['L898902C3', '1898902C3'].includes(passportValues[1]) &&
      JSON.stringify([passportValues[0], ...passportValues.slice(2)]) === JSON.stringify(['passport', '2012-04-15', '1974-08-12', 'UTO']),
    `${passport.seconds}s · ${passportValues.join(' | ')}`,
  )
  check('an expired ID is flagged', (await kyc.innerText()).includes('ID expired'))

  // Back to the Emirates ID and save, with the photo.
  await scan('emirates-id.png', 'UNITED ARAB EMIRATES', emiratesIdLines())
  check('photo can be saved to documents', await kyc.getByLabel(/Save the photo/).isChecked())
  await kyc.getByRole('button', { name: 'Save KYC' }).click()
  await m.locator('.m-toast', { hasText: 'ID photo added to documents' }).waitFor({ timeout: 15000 })
  check('KYC saved with the ID details', JSON.stringify(await values()) === JSON.stringify(['emirates-id', '784-1990-1234567-1', '2029-01-01', '1990-03-15', 'IND']))
  await m.getByRole('tab', { name: 'Documents' }).click()
  check('ID photo is in the lead’s documents', (await m.locator('.m-page, .mobile-app').first().innerText()).includes('emirates-id.png'))

  // Typed details are checked too.
  await m.getByRole('tab', { name: 'Overview' }).click()
  await kyc.getByLabel('ID number').fill('784-1990-123')
  await kyc.getByRole('button', { name: 'Save KYC' }).click()
  await kyc.getByText('An Emirates ID number has 15 digits and starts with 784.').waitFor({ timeout: 10000 })
  check('a wrong Emirates ID number is refused', true)
  await ctx.close()

  const real = errors.filter((e) => !/Download the React DevTools/.test(e))
  check('no browser errors (including the security policy)', real.length === 0, real.slice(0, 4).join(' | '))
  await browser.close()
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`)
})().catch((e) => {
  console.error('TEST CRASH:', e.message.split('\n').slice(0, 8).join('\n'))
  process.exit(2)
})
