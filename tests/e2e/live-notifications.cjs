// Push notifications end-to-end: turning them on in Settings, a real push
// through the browser's push service, instant notifications (a manager books
// a viewing for the agent), a reminder from the server's every-minute job,
// preferences, opening a lead from a notification, turning off and signing out.
// Needs fixtures from live-fixtures.cjs (setup) and push keys in .env.local.
//   node --env-file=.env.local <this file>
//
// Browsers only allow push in a normal (not private) window with a push service,
// so on Windows the agent uses Microsoft Edge with its own profile, in a window
// placed off-screen. Windows may briefly show the test notifications. Elsewhere
// the real-push checks are skipped.
const { BASE, launchBrowser, assertLocalDatabase, connectDb, passTwoStep } = require('./lib.cjs')
assertLocalDatabase()
const fs = require('fs')
const os = require('os')
const path = require('path')
const { randomUUID } = require('crypto')

const DOMAIN = 'svish-test.example.com'
const PASSWORD = 'Test-Passw0rd-' + 'svish'
let passed = 0
let failed = 0
const check = (name, ok, detail = '') => {
  ok ? passed++ : failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : '  -> ' + String(detail).slice(0, 300)}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

;(async () => {
  if (!process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) throw new Error('No push keys: run npm run push:keys and restart the app.')
  const db = await connectDb()
  const one = async (sql, args) => (await db.query(sql, args))[0][0]
  const poll = async (sql, args, ok = (row) => Boolean(row), tries = 40) => {
    let row
    for (let i = 0; i < tries; i++) {
      row = await one(sql, args)
      if (ok(row)) return row
      await wait(250)
    }
    return row
  }
  const lead = await one("SELECT id, team_id FROM leads WHERE name = 'Test Lead A1'")
  const agentA1 = await one('SELECT id FROM users WHERE email = ?', [`agenta1@${DOMAIN}`])

  const { chromium } = require('playwright')
  const realPush = process.platform === 'win32'
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'svish-push-e2e-'))
  const errors = []
  const signIn = async (page, who) => {
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
    await page.locator('input[type=email]').fill(`${who}@${DOMAIN}`)
    await page.locator('.password-wrap input').fill(PASSWORD)
    await page.getByRole('button', { name: /^Sign in/ }).click()
    if (who === 'admin') await passTwoStep(page, `admin@${DOMAIN}`)
  }
  /** Notifications the service worker is showing right now. */
  const shown = (page) =>
    page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration('/')
      if (!registration) return []
      return (await registration.getNotifications()).map((n) => ({ title: n.title, body: n.body, tag: n.tag, url: n.data && n.data.url }))
    })
  const waitForNotification = async (page, match, ms) => {
    const until = Date.now() + ms
    while (Date.now() < until) {
      const found = (await shown(page)).find(match)
      if (found) return found
      await wait(500)
    }
    return null
  }
  const closeNotifications = (page) =>
    page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration('/')
      for (const n of (await registration?.getNotifications()) ?? []) n.close()
    })

  // ======================= AGENT (desktop, real push) =======================
  const actx = realPush
    ? await chromium.launchPersistentContext(profile, {
        headless: false,
        channel: 'msedge',
        viewport: { width: 1440, height: 900 },
        args: ['--window-position=-32000,-32000'],
      })
    : await (await launchBrowser()).newContext({ viewport: { width: 1440, height: 900 } })
  await actx.grantPermissions(['notifications'], { origin: new URL(BASE).origin })
  const agent = actx.pages()[0] ?? (await actx.newPage())
  agent.on('pageerror', (e) => errors.push(e.message))
  await signIn(agent, 'agenta1')
  await agent.waitForSelector('.sidebar', { timeout: 30000 })
  const openSettings = async () => {
    await agent.locator('.sidebar nav button', { hasText: 'Settings' }).click()
    await agent.getByRole('radio', { name: 'Notifications', exact: true }).click()
    await agent.getByText('What to send me').waitFor()
  }
  await openSettings()
  const panel = agent.locator('.settings-panel')
  check('Settings has a Notifications tab with the five choices, all on (quiet hours off)', await (async () => {
    const boxes = panel.getByRole('group', { name: 'What to send me' }).getByRole('checkbox')
    if ((await boxes.count()) !== 5) return false
    for (let i = 0; i < 5; i++) if (!(await boxes.nth(i).isChecked())) return false
    if (await panel.getByRole('checkbox', { name: 'Pause notifications at night and on days off' }).isChecked()) return false
    const text = await panel.innerText()
    return ['New leads and viewings for me', 'Reminders', 'Morning summary', 'WhatsApp replies', 'Mentions'].every((label) => text.includes(label))
  })())
  check('this device starts with notifications off', (await panel.innerText()).includes('This device doesn’t get notifications yet.'))

  // Preferences are saved per person.
  await panel.getByRole('checkbox', { name: /Reminders/ }).uncheck()
  const prefsOff = await poll('SELECT notification_prefs FROM users WHERE id = ?', [agentA1.id], (r) => r && r.notification_prefs && r.notification_prefs.reminders === false)
  check('turning reminders off is saved', prefsOff && prefsOff.notification_prefs.reminders === false, JSON.stringify(prefsOff))
  await panel.getByRole('checkbox', { name: /Reminders/ }).check()
  const prefsOn = await poll('SELECT notification_prefs FROM users WHERE id = ?', [agentA1.id], (r) => r && r.notification_prefs && r.notification_prefs.reminders === true)
  check('turning reminders back on is saved', Boolean(prefsOn))

  if (realPush) {
    await panel.getByRole('button', { name: 'Turn on notifications' }).click()
    await panel.getByText('Notifications are on for this device.').waitFor({ timeout: 30000 })
    const device = await poll('SELECT * FROM push_subscriptions WHERE user_id = ?', [agentA1.id])
    check(
      'turning on saves this device for the agent (Microsoft push service)',
      device && new URL(device.endpoint).hostname.endsWith('notify.windows.com') && device.device === 'Edge on Windows',
      JSON.stringify(device && { host: new URL(device.endpoint).hostname, device: device.device }),
    )
    check('the device list shows "Edge on Windows"', (await panel.innerText()).includes('Edge on Windows'))

    // 1. A test notification through the real push service.
    await panel.getByRole('button', { name: 'Send a test notification' }).click()
    const test = await waitForNotification(agent, (n) => n.tag === 'test', 30000)
    check('a test notification arrives through the push service', test && test.title === 'Notifications are working', JSON.stringify(test))
    await closeNotifications(agent)

    // 2. Instant: the manager books a viewing for the agent's lead.
    const mbrowser = await launchBrowser()
    const mctx = await mbrowser.newContext({ viewport: { width: 1440, height: 900 } })
    const manager = await mctx.newPage()
    manager.on('pageerror', (e) => errors.push(e.message))
    await signIn(manager, 'managera')
    await manager.waitForSelector('.sidebar', { timeout: 30000 })
    await manager.locator('.sidebar nav button', { hasText: 'Leads' }).click()
    await manager.locator('.leads-table tbody tr', { hasText: 'Test Lead A1' }).click()
    await manager.waitForSelector('.detail-header')
    await manager.locator('.activity-tabs button', { hasText: 'Viewings' }).click()
    await manager.getByRole('button', { name: '+ Schedule viewing' }).click()
    await manager.getByLabel('Location', { exact: true }).fill('E2E Push Tower, Business Bay')
    await manager.getByRole('button', { name: 'Schedule', exact: true }).click()
    const booked = await waitForNotification(agent, (n) => n.title === 'Viewing booked for you', 30000)
    check(
      'the agent is told when the manager books a viewing for them',
      booked && booked.body.includes('Test Lead A1') && booked.body.includes('E2E Push Tower') && booked.body.includes('(by Test managerA)'),
      JSON.stringify(booked),
    )
    check('tapping it would open the lead', booked && booked.url.endsWith(`/?lead=${lead.id}`), booked && booked.url)
    await mbrowser.close()
    await closeNotifications(agent)

    // 3. A reminder from the server's every-minute job, 15 minutes before a task.
    const taskId = randomUUID()
    // Times are UTC; the MySQL server's own NOW() may be in local time, so pass the time in.
    await db.query(
      "INSERT INTO crm_tasks (id, title, lead_id, assignee_id, team_id, due_at, status) VALUES (?, 'E2E push reminder task', ?, ?, ?, ?, 'open')",
      [taskId, lead.id, agentA1.id, lead.team_id, new Date(Date.now() + 10 * 60_000)],
    )
    const reminder = await waitForNotification(agent, (n) => n.tag === `task-${taskId}`, 100000)
    check(
      'the reminder job sends "Task due at …" about 15 minutes before',
      reminder && /^Task due at \d{1,2}:\d{2} [AP]M$/.test(reminder.title) && reminder.body === 'E2E push reminder task · Test Lead A1',
      JSON.stringify(reminder),
    )
    const delivery = await one('SELECT COUNT(*) AS n FROM push_deliveries WHERE user_id = ? AND `key` LIKE ?', [agentA1.id, `task:${taskId}:%`])
    check('the reminder is recorded once, so it is not sent again', delivery.n === 1, JSON.stringify(delivery))
    await closeNotifications(agent)
  } else {
    console.log('SKIP  real push checks (Windows + Microsoft Edge only)')
  }

  // Opening a notification: the app opens the lead from the link…
  await agent.goto(`${BASE}/?lead=${lead.id}`, { waitUntil: 'networkidle' })
  await agent.waitForSelector('.detail-header', { timeout: 30000 })
  check('a notification link opens the lead', (await agent.locator('.detail-header').innerText()).includes('Test Lead A1'))
  check('…and tidies the address bar', new URL(agent.url()).search === '', agent.url())
  await agent.locator('.back-btn').click()
  // …or, when the app is already open, from the service worker's message.
  await agent.evaluate(() =>
    navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'svish-open', url: '/?page=tasks' } })),
  )
  await wait(1500)
  check('a notification for tasks opens the Tasks page in the open app', await agent.locator('.sidebar nav button.active', { hasText: 'Tasks' }).count() === 1)

  if (realPush) {
    // Turning off on this device forgets it.
    await openSettings()
    await panel.getByRole('button', { name: 'Turn off on this device' }).click()
    await panel.getByText('Notifications are off for this device.').waitFor({ timeout: 15000 })
    const off = await poll('SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?', [agentA1.id], (r) => r && r.n === 0)
    check('turning off removes the device', off && off.n === 0, JSON.stringify(off))
    // Signing out stops notifications on the device too.
    await panel.getByRole('button', { name: 'Turn on notifications' }).click()
    await panel.getByText('Notifications are on for this device.').waitFor({ timeout: 30000 })
    await poll('SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?', [agentA1.id], (r) => r && r.n === 1)
    await agent.locator('.sidebar-account-trigger').click()
    await agent.getByRole('button', { name: /Log out/ }).click()
    await agent.locator('input[type=email]').waitFor({ timeout: 30000 })
    const out = await poll('SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?', [agentA1.id], (r) => r && r.n === 0)
    check('signing out stops notifications on this device', out && out.n === 0, JSON.stringify(out))
  }
  await actx.close()
  fs.rmSync(profile, { recursive: true, force: true })

  // ============================ AGENT (mobile) ============================
  const browser = await launchBrowser()
  const mob = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const phone = await mob.newPage()
  phone.on('pageerror', (e) => errors.push(e.message))
  await signIn(phone, 'agenta2')
  await phone.waitForSelector('.mobile-app', { timeout: 30000 })
  await phone.locator('nav button', { hasText: 'More' }).click()
  await phone.getByRole('button', { name: 'Settings', exact: true }).click()
  await phone.getByText('What to send me').waitFor({ timeout: 15000 })
  const mobileText = await phone.locator('.m-preference-settings').innerText()
  check(
    'phone Settings has a Notifications section with the choices',
    mobileText.includes('NOTIFICATIONS') && mobileText.includes('Morning summary') && mobileText.includes('This device'),
    mobileText.slice(0, 300),
  )
  await browser.close()

  check('no page errors', errors.length === 0, errors.join(' | '))
  await db.end()
  console.log(`\n${passed}/${passed + failed} checks passed`)
  process.exit(failed ? 1 : 0)
})().catch((error) => {
  console.error('CRASH', error)
  process.exit(1)
})
