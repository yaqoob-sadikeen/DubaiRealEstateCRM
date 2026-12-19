// Portal listings and sharing against MySQL: a manager lists a property with a
// photo on Property Finder, the admin creates the feed link, the feed and photo
// are read the way a portal would, and the phone's share menu gets the photo
// as a file with a note on the lead's timeline. Needs fixtures (live-fixtures.cjs setup).
//   node --env-file=.env.local <this file>
const { BASE, OUTPUT_DIR, launchBrowser, assertLocalDatabase, connectDb, passTwoStep } = require('./lib.cjs')
assertLocalDatabase()

const DOMAIN = 'svish-test.example.com'
const PASSWORD = 'Test-Passw0rd-' + 'svish'
const TITLE = 'E2E Property Portal 1BR'
let passed = 0
let failed = 0
const check = (name, ok, detail = '') => {
  ok ? passed++ : failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : '  -> ' + String(detail).slice(0, 300)}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
// 2×2 red PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==',
  'base64',
)

;(async () => {
  const db = await connectDb()
  const one = async (sql, args) => (await db.query(sql, args))[0][0]
  const poll = async (sql, args, ok = (row) => Boolean(row)) => {
    let row
    for (let i = 0; i < 40; i++) {
      row = await one(sql, args)
      if (ok(row)) return row
      await wait(250)
    }
    return row
  }
  const browser = await launchBrowser()
  const errors = []
  const watch = (p) => p.on('pageerror', (e) => errors.push(e.message))
  const signIn = async (page, who, ready) => {
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
    await page.locator('input[type=email]').fill(`${who}@${DOMAIN}`)
    await page.locator('.password-wrap input').fill(PASSWORD)
    await page.getByRole('button', { name: /^Sign in/ }).click()
    if (who === 'admin') await passTwoStep(page, `admin@${DOMAIN}`, ready)
    await page.waitForSelector(ready, { timeout: 30000 })
  }

  try {
    // ===================== Manager lists a property with a photo =====================
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    watch(page)
    page.on('dialog', (dialog) => dialog.accept())
    await signIn(page, 'managera', '.sidebar')
    await page.locator('.sidebar nav button', { hasText: 'Properties' }).click()
    await page.getByRole('button', { name: '+ Add property' }).click()
    const form = page.getByRole('dialog', { name: 'Add property' })
    await form.getByLabel('Title').fill(TITLE)
    await form.getByLabel('Price (AED)').fill('1500000')
    await form.getByLabel('Area / community').fill('Dubai Marina')
    await form.getByLabel(/^Bedrooms/).fill('1')
    await form.getByLabel('Property Finder').check()
    await form.getByRole('button', { name: 'Save property' }).click()
    check('server refuses a portal listing without a permit', (await form.getByRole('alert').innerText().catch(() => '')).includes('permit number'))
    await form.getByLabel(/^Permit no\./).fill('7100999888')
    await form.getByRole('button', { name: 'Save property' }).click()
    await form.waitFor({ state: 'detached' })
    const row = await poll('SELECT id, publish_property_finder, publish_bayut FROM properties WHERE title = ?', [TITLE])
    check('saved as listed on Property Finder only', row && row.publish_property_finder === 1 && row.publish_bayut === 0, JSON.stringify(row))
    await page.getByRole('button', { name: new RegExp(TITLE) }).first().click()
    const detail = page.getByRole('dialog', { name: TITLE })
    await detail.getByLabel('Add photos').setInputFiles({ name: 'front.png', mimeType: 'image/png', buffer: PNG })
    const photo = await poll('SELECT id FROM property_photos WHERE property_id = ?', [row.id])
    check('photo uploaded', Boolean(photo))
    await detail.getByRole('button', { name: 'Close' }).last().click()

    // ===================== Admin creates the feed links =====================
    const admin = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    watch(admin)
    admin.on('dialog', (dialog) => dialog.accept())
    await signIn(admin, 'admin', '.sidebar')
    await admin.locator('.sidebar nav button', { hasText: 'Settings' }).click()
    await admin.getByRole('radio', { name: 'Portal listings' }).click()
    const pf = admin.getByRole('region', { name: 'Property Finder' })
    await pf.getByRole('button', { name: 'Create feed link' }).click()
    const url = (await pf.getByLabel('Property Finder feed link').innerText()).trim()
    check('feed link shown once, with the pf_ token', /\/api\/portal-feed\/pf_[A-Za-z0-9_-]{32}$/.test(url), url)
    const stored = await one("SELECT token_hash FROM portal_feeds WHERE portal = 'property-finder' AND active = 1")
    check('only a hash of the link is stored', stored && !url.includes(stored.token_hash) && stored.token_hash.length === 64)

    // Read it as Property Finder would (no session cookie).
    const feed = await fetch(url)
    const xml = await feed.text()
    check('feed answers with XML', feed.status === 200 && (feed.headers.get('content-type') || '').includes('application/xml'), feed.status)
    check('feed carries the listing with its permit', xml.includes(`<title_en><![CDATA[${TITLE}]]></title_en>`) && xml.includes('<permit_number><![CDATA[7100999888]]></permit_number>'))
    check('feed lists the manager as agent', xml.includes(`<email><![CDATA[managera@${DOMAIN}]]></email>`))
    const photoUrl = (xml.match(/<url[^>]*><!\[CDATA\[([^\]]+)\]\]><\/url>/) || [])[1]
    check('feed has the photo link', Boolean(photoUrl) && photoUrl.includes(photo.id), photoUrl)
    const image = photoUrl ? await fetch(photoUrl) : null
    check('portal can download the photo', image && image.status === 200 && image.headers.get('content-type') === 'image/png')
    const privatePhoto = await fetch(`${BASE}/api/property-photos/${photo.id}`)
    check('the normal photo link still needs a sign-in', privatePhoto.status === 401)

    const by = admin.getByRole('region', { name: 'Bayut & dubizzle' })
    await by.getByRole('button', { name: 'Create feed link' }).click()
    const bayutXml = await (await fetch((await by.getByLabel('Bayut & dubizzle feed link').innerText()).trim())).text()
    check('Bayut feed leaves out a Property Finder-only listing', !bayutXml.includes(TITLE))

    await admin.reload({ waitUntil: 'networkidle' })
    await admin.locator('.sidebar nav button', { hasText: 'Settings' }).click()
    await admin.getByRole('radio', { name: 'Portal listings' }).click()
    const pfText = await admin.getByRole('region', { name: 'Property Finder' }).innerText()
    check('settings show when the portal last read the feed', pfText.includes('last read by Property Finder') && pfText.includes('1 listing in the feed'), pfText)
    await admin.screenshot({ path: `${OUTPUT_DIR}/live-portals-settings.png` })

    // Reserving the property takes it off at the next read.
    await db.query("UPDATE properties SET status = 'reserved' WHERE id = ?", [row.id])
    check('reserved property drops out of the feed', !(await (await fetch(url)).text()).includes(TITLE))
    check('and its photo is private again', (await fetch(photoUrl)).status === 404)
    await db.query("UPDATE properties SET status = 'available' WHERE id = ?", [row.id])

    await admin.getByRole('region', { name: 'Property Finder' }).getByRole('button', { name: 'Turn off' }).click()
    await poll("SELECT id FROM portal_feeds WHERE portal = 'property-finder' AND active = 1", [], (r) => !r)
    check('turned-off link stops working', (await fetch(url)).status === 404)
    check('WhatsApp webhook is off until it is set up', (await fetch(`${BASE}/api/whatsapp/webhook`)).status === 404)

    // ===================== Phone: share with the photo =====================
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    const m = await mctx.newPage()
    watch(m)
    await m.addInitScript(() => {
      window.__shared = []
      navigator.canShare = (data) => Boolean(data && data.files)
      navigator.share = async (data) => {
        window.__shared.push({
          title: data.title,
          text: data.text,
          files: (data.files || []).map((file) => ({ name: file.name, type: file.type, size: file.size })),
        })
      }
    })
    await signIn(m, 'managera', '.m-bottom-nav')
    await m.locator('nav button', { hasText: 'More' }).click()
    await m.getByRole('button', { name: /^Properties/ }).click()
    await m.getByRole('button', { name: new RegExp(TITLE) }).first().click()
    await m.getByRole('dialog', { name: TITLE }).getByRole('button', { name: 'Share' }).click()
    const share = m.getByRole('dialog', { name: `Share ${TITLE}` })
    await share.getByLabel('Sharing with').selectOption({ label: 'Test Lead A-manager' })
    await share.getByRole('button', { name: 'Share…' }).waitFor()
    await share.getByRole('button', { name: 'Share…' }).click()
    await share.waitFor({ state: 'detached' })
    const shared = await m.evaluate(() => window.__shared)
    check(
      'share menu gets the details and the photo as a file',
      shared.length === 1 && shared[0].text.includes('AED 1,500,000') && shared[0].files.length === 1 && shared[0].files[0].type === 'image/png' && shared[0].files[0].name === 'e2e-property-portal-1br-1.png',
      JSON.stringify(shared),
    )
    const note = await poll(
      "SELECT a.notes FROM activities a JOIN leads l ON l.id = a.lead_id WHERE l.name = 'Test Lead A-manager' AND a.notes LIKE 'Shared E2E Property Portal%'",
    )
    check('share noted on the lead timeline', note && note.notes === `Shared ${TITLE} (AED 1,500,000)`, JSON.stringify(note))
    await mctx.close()
  } catch (error) {
    failed++
    console.log('CRASH', error)
  } finally {
    await db.query("DELETE FROM portal_feeds WHERE created_by_id IN (SELECT id FROM users WHERE email LIKE ?)", [`%@${DOMAIN}`])
    await db.end()
    await browser.close()
  }
  check('no browser errors', errors.length === 0, errors.slice(0, 3).join(' | '))
  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
})()
