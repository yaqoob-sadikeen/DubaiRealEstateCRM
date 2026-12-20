const { BASE, OUTPUT_DIR, launchBrowser, assertLocalDatabase } = require('./lib.cjs')
const path = require('path')
const fs = require('fs')

const OUT = OUTPUT_DIR
const expectations = {
  Admin: { name: 'Vishwa', nav: ['Dashboard', 'Leads', 'Pipeline', 'Deals', 'Properties', 'Tasks', 'Calendar', 'Reports', 'Team', 'Settings'], addUser: true, roleEditable: true },
  Manager: { name: 'Suhail Sadikeen', nav: ['Dashboard', 'Leads', 'Pipeline', 'Deals', 'Properties', 'Tasks', 'Calendar', 'Reports', 'Team', 'Settings'], addUser: false, roleEditable: false },
  Agent: { name: 'Kavindi Perera', nav: ['Dashboard', 'Leads', 'Pipeline', 'Deals', 'Properties', 'Tasks', 'Calendar', 'Reports', 'Settings'], addUser: false, roleEditable: false },
}
const uploadFile = path.join(OUT, 'passport.txt')
fs.writeFileSync(uploadFile, 'test passport scan')

const results = []
const check = (role, name, ok, detail = '') => {
  results.push({ role, name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} [${role}] ${name}${detail ? ' — ' + detail : ''}`)
}
const tabCount = async (page, label) =>
  Number((await page.locator('.saved-tabs button', { hasText: label }).locator('span').textContent())?.trim())

;(async () => {
  const browser = await launchBrowser()
  for (const [role, exp] of Object.entries(expectations)) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push('console: ' + m.text())
    })
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
    const prefilled = await page.locator('.login-card input[type=email]').inputValue()
    check(role, 'login form has no prefilled credentials', prefilled === '', `email="${prefilled}"`)
    await page.getByRole('button', { name: new RegExp(`^${role}`) }).click()
    await page.waitForSelector('.sidebar', { timeout: 20000 })
    const userRole = await page.locator('.sidebar-user > div > span').first().textContent()
    check(role, 'signed in with role', userRole?.trim() === role, `sidebar shows "${userRole?.trim()}"`)

    const navLabels = (await page.locator('.sidebar nav button span').allTextContents()).map((s) => s.trim())
    check(role, 'navigation matches role', JSON.stringify(navLabels) === JSON.stringify(exp.nav), navLabels.join(', '))

    for (const label of navLabels) {
      await page.locator('.sidebar nav button', { hasText: label }).first().click()
      await page.waitForTimeout(400)
      check(role, `page "${label}" renders`, (await page.locator('.content').count()) > 0)
      if (label === 'Team') {
        const addUser = await page.getByRole('button', { name: /Add user/ }).count()
        check(role, '"Add user" visibility', (addUser > 0) === exp.addUser, `visible=${addUser > 0}`)
        if (exp.addUser) {
          await page.getByRole('button', { name: /Add user/ }).click()
          const inputs = page.locator('.desktop-modal input')
          await inputs.nth(0).fill('Test Person')
          await inputs.nth(1).fill('test.person@example.com')
          await page.locator('.desktop-modal').getByRole('button', { name: 'Create user' }).click()
          await page.waitForTimeout(400)
          check(role, 'admin can add a user', (await page.locator('.team-card', { hasText: 'Test Person' }).count()) > 0)
        }
        await page.locator('.team-card').first().getByRole('button').last().click()
        await page.waitForTimeout(300)
        const roleSelect = page.locator('.team-profile-body select').first()
        const disabled = await roleSelect.isDisabled()
        check(role, 'role field editable only by admin', disabled === !exp.roleEditable, `disabled=${disabled}`)
        await page.locator('.desktop-modal-footer').getByRole('button', { name: 'Close' }).click()
      }
      if (label === 'Tasks') {
        await page.getByRole('button', { name: /New task|Add task/ }).first().click().catch(() => {})
        await page.waitForTimeout(300)
        const leadOptions = await page.locator('.desktop-modal select').first().locator('option').allTextContents().catch(() => [])
        if (leadOptions.length) {
          check(role, 'task "Related lead" list matches visible leads', role !== 'Agent' || !leadOptions.some((o) => /Rohan|Leila/.test(o)), `${leadOptions.length - 1} leads`)
          await page.keyboard.press('Escape')
          await page.locator('.desktop-modal-footer').getByRole('button', { name: /Cancel|Close/ }).first().click().catch(() => {})
        }
      }
    }

    // Leads page
    await page.locator('.sidebar nav button', { hasText: 'Leads' }).first().click()
    await page.waitForTimeout(400)
    const rows = await page.locator('.leads-table tbody tr').count()
    const rowText = await page.locator('.leads-table tbody tr').allTextContents()
    if (role === 'Agent') {
      const foreign = rowText.filter((t) => /Rohan Shah|Leila Haddad/.test(t)).length
      check(role, 'agent sees only own leads', rows > 0 && foreign === 0, `${rows} rows, ${foreign} belonging to others`)
      const mine = await tabCount(page, 'My leads')
      const all = await tabCount(page, 'All')
      check(role, '"My leads" counts the signed-in agent', mine === all && mine > 0, `my=${mine}, all=${all}`)
    } else {
      check(role, 'sees all leads', rows > 8, `${rows} rows`)
      const mine = await tabCount(page, 'My leads')
      // The demo manager owns the five leads no agent was given; the admin owns none.
      const expected = role === 'Manager' ? 5 : 0
      check(role, '"My leads" counts the signed-in person, not Kavindi', mine === expected, `my=${mine}, expected ${expected}`)
    }

    if (role === 'Manager') {
      const firstName = (await page.locator('.leads-table tbody tr .name-cell strong').first().textContent())?.trim()
      await page.locator('.leads-table tbody tr input[type=checkbox]').first().check()
      const options = await page.getByLabel('Assign selected leads to').locator('option').allTextContents()
      await page.getByLabel('Assign selected leads to').selectOption({ label: 'Leila Haddad' })
      await page.locator('.bulkbar').getByRole('button', { name: 'Assign' }).click()
      await page.waitForTimeout(600)
      const row = page.locator('.leads-table tbody tr', { hasText: firstName })
      check(role, 'bulk assign updates lead', (await row.first().textContent())?.includes('Leila Haddad'), `options: ${options.join(', ')}`)
    }

    // Add a lead through the drawer
    await page.getByRole('button', { name: /Add lead/ }).first().click()
    await page.waitForTimeout(400)
    await page.getByPlaceholder('e.g. Priya Sharma').fill(`Test Client ${role}`)
    await page.getByPlaceholder('Phone number').fill('50 123 4567')
    await page.locator('.field', { hasText: 'Budget max' }).locator('input').fill('2500000')
    // Admins own no leads, so they pick a manager or agent.
    if (role === 'Admin') await page.locator('.drawer').getByLabel('Assigned to').selectOption({ label: 'Kavindi Perera' })
    await page.getByRole('button', { name: 'Add lead' }).last().click()
    await page.waitForTimeout(600)
    const newRow = page.locator('.leads-table tbody tr', { hasText: `Test Client ${role}` })
    check(role, 'add lead', (await newRow.count()) > 0)
    if (await newRow.count()) {
      const t = (await newRow.first().textContent()) || ''
      check(role, 'new lead starts in "New" stage', /New/.test(t), t.slice(0, 120))
    }

    // Lead detail: timeline, tasks, notes, documents
    await page.locator('.leads-table tbody tr').first().click()
    await page.waitForTimeout(500)
    const textarea = page.locator('textarea[placeholder^="What happened"]')
    await textarea.fill('Called client about payment plan')
    await page.getByRole('button', { name: 'Add activity' }).click()
    await page.waitForTimeout(400)
    check(role, 'log activity on lead', (await page.getByText('Called client about payment plan').count()) > 0)

    await page.locator('.activity-tabs button', { hasText: 'Tasks' }).click()
    await page.waitForTimeout(300)
    await page.getByPlaceholder('Add a task...').fill('Send brochure to client')
    await page.locator('.inline-add').getByRole('button', { name: /Pick a due date|Due date/ }).click()
    await page.getByRole('dialog', { name: 'Choose due date' }).getByRole('button', { name: 'Tomorrow' }).click()
    await page.getByPlaceholder('Add a task...').locator('xpath=ancestor::div[1]').getByRole('button', { name: /Add/ }).click()
    await page.waitForTimeout(400)
    check(role, 'add task on lead', (await page.getByText('Send brochure to client').count()) > 0)

    check(role, 'no private notes tab', (await page.locator('.activity-tabs button', { hasText: 'Notes' }).count()) === 0)

    await page.locator('.activity-tabs button', { hasText: 'Documents' }).click()
    await page.waitForTimeout(300)
    const fileInput = page.getByLabel('Choose secure client document')
    if (await fileInput.count()) {
      await fileInput.setInputFiles(uploadFile)
      await page.getByRole('button', { name: /Upload securely/ }).click()
      await page.waitForTimeout(400)
      check(role, 'upload document', (await page.getByText('Uploaded securely').count()) > 0)
    } else check(role, 'upload document', false, 'no file input')
    await page.screenshot({ path: `${OUT}/${role.toLowerCase()}-lead.png`, fullPage: true })

    await page.locator('.sidebar-account-trigger').click()
    await page.getByRole('button', { name: /Log out/ }).click()
    await page.waitForSelector('.login-card', { timeout: 10000 })
    check(role, 'log out returns to login', true)

    // Mobile viewport
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    const m = await mctx.newPage()
    m.on('pageerror', (e) => errors.push('mobile pageerror: ' + e.message))
    m.on('console', (msg) => {
      if (msg.type() === 'error') errors.push('mobile console: ' + msg.text())
    })
    await m.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
    await m.getByRole('button', { name: new RegExp(`^${role}`) }).click()
    await m.waitForTimeout(1500)
    check(role, 'mobile login works', (await m.locator('.login-card').count()) === 0)
    const bottomNav = await m.locator('.m-bottom-nav button').allTextContents()
    for (const label of bottomNav.map((s) => s.trim()).filter(Boolean)) {
      await m.locator('.m-bottom-nav button', { hasText: label }).first().click()
      await m.waitForTimeout(400)
    }
    check(role, 'mobile bottom navigation works', bottomNav.length > 0, bottomNav.map((s) => s.trim()).join(', '))
    await m.screenshot({ path: `${OUT}/${role.toLowerCase()}-mobile.png` })
    await mctx.close()

    check(role, 'no browser errors', errors.length === 0, errors.slice(0, 5).join(' | '))
    await context.close()
  }
  await browser.close()
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  process.exit(failed.length ? 1 : 0)
})().catch((e) => {
  console.error('TEST CRASH:', e.message.split('\n').slice(0, 6).join('\n'))
  process.exit(2)
})
