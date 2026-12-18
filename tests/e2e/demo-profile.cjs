// White sidebar with the burgundy Uiverse-style buttons, and profile pictures:
// upload, take with the (fake) camera and remove — from the sidebar, the Team
// page (admins for anyone; managers only see pictures) and the phone profile.
const { BASE, OUTPUT_DIR, launchBrowser } = require('./lib.cjs')
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const BURGUNDY = 'rgb(113, 19, 35)'

/** A wide PNG drawn in the page, so the square crop can be checked. */
const widePng = (page) =>
  page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 800
    canvas.height = 400
    const context = canvas.getContext('2d')
    context.fillStyle = '#2a6f97'
    context.fillRect(0, 0, 800, 400)
    context.fillStyle = '#f4d35e'
    context.beginPath()
    context.arc(400, 200, 150, 0, Math.PI * 2)
    context.fill()
    return canvas.toDataURL('image/png').split(',')[1]
  })
const photoFile = async (page) => ({ name: 'me.png', mimeType: 'image/png', buffer: Buffer.from(await widePng(page), 'base64') })
/** Size of the picture shown in an avatar, once it has loaded. */
const shownPicture = (locator) =>
  locator.evaluate(async (img) => {
    if (!img.complete) await new Promise((resolve) => img.addEventListener('load', resolve, { once: true }))
    return { src: img.src, width: img.naturalWidth, height: img.naturalHeight }
  })
const style = (locator) =>
  locator.evaluate((el) => {
    const s = getComputedStyle(el)
    return {
      bg: s.backgroundColor,
      color: s.color,
      spacing: s.letterSpacing,
      transform: s.textTransform,
      radius: s.borderRadius,
      shadow: s.boxShadow,
      move: s.transform,
    }
  })

;(async () => {
  const browser = await launchBrowser(['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
  const errors = []
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()))
  }

  // ================= Desktop: sidebar buttons =================
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' })
  await ctx.grantPermissions(['camera'], { origin: BASE })
  const page = await ctx.newPage()
  watch(page)
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await page.getByRole('button', { name: /^Admin/ }).click()
  await page.waitForSelector('.topbar')
  const nav = page.locator('.sidebar nav')
  const leadsBtn = nav.getByRole('button', { name: 'Leads' })

  const resting = await style(leadsBtn)
  check('nav button: pill shape, uppercase, 1.5px letters', resting.radius === '50px' && resting.transform === 'uppercase' && resting.spacing === '1.5px', JSON.stringify(resting))
  check('nav button: white at rest', resting.bg === 'rgb(255, 255, 255)', resting.bg)
  const current = await style(nav.getByRole('button', { name: 'Dashboard' }))
  check('current page button is burgundy', current.bg === BURGUNDY && current.color === 'rgb(255, 255, 255)', `${current.bg} / ${current.color}`)

  await leadsBtn.hover()
  await page.waitForTimeout(700) // the 0.5 s transition
  const hovered = await style(leadsBtn)
  check('hover: burgundy fill, white text', hovered.bg === BURGUNDY && hovered.color === 'rgb(255, 255, 255)', `${hovered.bg} / ${hovered.color}`)
  check('hover: letters spread to 3px', hovered.spacing === '3px', hovered.spacing)
  check('hover: burgundy glow (not purple)', hovered.shadow.includes(BURGUNDY) && !hovered.shadow.includes('93, 24, 220'), hovered.shadow)
  const box = await leadsBtn.boundingBox()
  await page.mouse.down()
  await page.waitForTimeout(250)
  const pressed = await style(leadsBtn)
  await page.mouse.up()
  check('press: the button sinks 10px', pressed.move === 'matrix(1, 0, 0, 1, 0, 10)', pressed.move)
  check('the label still fits when spread', box.width <= 228, `${box.width}px`)
  await page.waitForSelector('.page-header h1:text("Leads")', { timeout: 5000 }).catch(() => undefined)
  check('clicking still opens the page', (await page.locator('.page-header h1').first().innerText()).includes('Leads'))
  await page.mouse.move(900, 500)
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${OUTPUT_DIR}/sidebar-light.png`, clip: { x: 0, y: 0, width: 260, height: 900 } })

  // ================= Desktop: own picture from the account menu =================
  await page.getByRole('button', { name: 'Account options' }).click()
  await page.getByRole('button', { name: 'Profile picture' }).click()
  const dialog = page.getByRole('dialog', { name: 'Your profile picture' })
  await dialog.waitFor()
  check('account menu opens the picture editor', (await dialog.getByRole('button', { name: 'Upload photo' }).count()) === 1)
  await dialog.getByLabel('Choose a profile picture').setInputFiles(await photoFile(page))
  await dialog.getByRole('button', { name: 'Remove' }).waitFor({ timeout: 10000 })
  const sideImg = page.locator('.sidebar-user .avatar img')
  check('upload: sidebar shows the picture', (await sideImg.count()) === 1)
  check('upload: top bar shows the picture', (await page.locator('.top-avatar .avatar img').count()) === 1)
  const uploaded = await shownPicture(sideImg)
  check('upload: cropped to a square (800×400 → 400×400)', uploaded.width === 400 && uploaded.height === 400, `${uploaded.width}×${uploaded.height}`)

  await dialog.getByRole('button', { name: 'Take photo' }).click()
  const camera = page.getByRole('dialog', { name: 'Take a profile picture' })
  await camera.waitFor()
  check('take photo: live camera preview', (await camera.getByLabel('Camera preview').count()) === 1)
  const capture = camera.getByRole('button', { name: 'Capture' })
  await page.waitForFunction(() => {
    const button = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Capture')
    return button && !button.disabled
  }, null, { timeout: 15000 })
  await capture.click()
  const closed = await camera.waitFor({ state: 'detached', timeout: 15000 }).then(() => true, () => false)
  check('take photo: Capture closes the camera', closed, closed ? '' : await camera.innerText().catch(() => 'no dialog'))
  if (!closed) await camera.getByRole('button', { name: 'Cancel' }).click()
  await page.waitForFunction((old) => document.querySelector('.sidebar-user .avatar img')?.src !== old, uploaded.src, { timeout: 10000 })
  const taken = await shownPicture(sideImg)
  check('take photo: saved as a square of at most 512px', taken.width === taken.height && taken.width >= 256 && taken.width <= 512, `${taken.width}×${taken.height}`)
  check('take photo: camera is off after capture', await page.evaluate(() => !document.querySelector('video')))

  await dialog.getByRole('button', { name: 'Remove' }).click()
  await dialog.getByRole('button', { name: 'Upload photo' }).waitFor({ timeout: 10000 })
  check('remove: initials are back', (await sideImg.count()) === 0 && (await page.locator('.sidebar-user .avatar').innerText()).length > 0)
  await dialog.getByRole('button', { name: 'Close' }).first().click()

  // ================= Desktop: admin sets a colleague's picture =================
  await nav.getByRole('button', { name: 'Team' }).click()
  const cards = page.locator('.team-card')
  await cards.first().waitFor()
  const colleague = cards.nth(1)
  const colleagueName = await colleague.locator('h2').innerText()
  await colleague.getByRole('button', { name: /View profile/ }).click()
  const profile = page.locator('.team-profile-modal')
  check('admin: colleague profile has the picture editor', (await profile.getByRole('button', { name: 'Upload photo' }).count()) === 1)
  await profile.getByLabel('Choose a profile picture').setInputFiles(await photoFile(page))
  await profile.getByRole('button', { name: 'Remove' }).waitFor({ timeout: 10000 })
  await profile.getByRole('button', { name: 'Close', exact: true }).click()
  check(`admin: ${colleagueName}'s team card shows the picture`, (await colleague.locator('.avatar img').count()) === 1)
  await page.screenshot({ path: `${OUTPUT_DIR}/team-photos.png` })
  await ctx.close()

  // ================= Desktop: a manager only sees colleagues' pictures =================
  const mctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const mpage = await mctx.newPage()
  watch(mpage)
  await mpage.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await mpage.getByRole('button', { name: /^Manager/ }).click()
  await mpage.waitForSelector('.topbar')
  await mpage.locator('.sidebar nav').getByRole('button', { name: 'Team' }).click()
  const managerCards = mpage.locator('.team-card')
  await managerCards.first().waitFor()
  let otherIndex = 0
  for (let i = 0; i < (await managerCards.count()); i++) {
    if (!(await managerCards.nth(i).locator('h2').innerText()).includes('Manager')) {
      otherIndex = i
      break
    }
  }
  await managerCards.nth(otherIndex).getByRole('button', { name: /View profile/ }).click()
  check('manager: no editor on a colleague’s profile', (await mpage.locator('.team-profile-modal').getByRole('button', { name: 'Upload photo' }).count()) === 0)
  await mctx.close()

  // ================= Phone: own picture on the profile page =================
  const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const phone = await pctx.newPage()
  watch(phone)
  await phone.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
  await phone.getByRole('button', { name: /^Agent/ }).click()
  await phone.waitForSelector('.mobile-app')
  await phone.locator('nav button', { hasText: 'More' }).click()
  await phone.locator('.m-more-profile').click()
  const editor = phone.getByRole('group', { name: 'Profile picture' })
  await editor.waitFor()
  check('phone: Upload photo and Take photo buttons', (await editor.getByRole('button', { name: 'Upload photo' }).count()) === 1 && (await editor.getByRole('button', { name: 'Take photo' }).count()) === 1)
  const selfieCapture = await editor.getByLabel('Take a profile picture').getAttribute('capture')
  check('phone: Take photo opens the front camera', selfieCapture === 'user', String(selfieCapture))
  await editor.getByLabel('Choose a profile picture').setInputFiles(await photoFile(phone))
  await editor.getByRole('button', { name: 'Remove' }).waitFor({ timeout: 10000 })
  check('phone: profile shows the picture', (await phone.locator('.m-profile .m-avatar img').count()) === 1)
  check('phone: "Profile picture saved" message', (await phone.getByText('Profile picture saved').count()) > 0)
  await phone.screenshot({ path: `${OUTPUT_DIR}/phone-profile-photo.png` })
  await phone.locator('nav button', { hasText: 'More' }).click()
  check('phone: More page shows the picture', (await phone.locator('.m-more-profile img').count()) === 1)
  await pctx.close()

  check('no browser errors', errors.length === 0, errors.slice(0, 4).join(' | '))
  await browser.close()
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`)
  process.exit(results.every((r) => r.ok) ? 0 : 1)
})().catch((e) => {
  console.error('TEST CRASH:', e.message.split('\n').slice(0, 8).join('\n'))
  process.exit(2)
})
