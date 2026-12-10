const { BASE, OUTPUT_DIR, launchBrowser, assertLocalDatabase } = require('./lib.cjs')
const OUT = OUTPUT_DIR
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

;(async () => {
  const browser = await launchBrowser()
  const errors = []
  for (const role of ['Manager', 'Agent']) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
    await page.evaluate(() => localStorage.setItem('svish-desktop-theme', 'Light'))
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 })
    await page.getByRole('button', { name: new RegExp(`^${role}`) }).click()
    await page.locator('.sidebar nav button', { hasText: 'Leads' }).click()
    await page.locator('.leads-table tbody tr').first().click()

    const section = page.locator('.info-card', { hasText: 'Interested properties' })
    const modal = page.locator('.property-editor')
    const cards = section.locator('.property-card')
    await section.waitFor()
    // Properties start empty now: add one through the real form first.
    await section.getByRole('button', { name: /Add property or project/ }).click()
    await modal.locator('input').nth(0).fill('Marina Vista · Tower 2')
    await modal.locator('input').nth(1).fill('2 BR · 1,148 sq ft · Emaar')
    await modal.locator('input').nth(2).fill('AED 2,480,000')
    await modal.getByRole('button', { name: 'Add property' }).click()
    await cards.first().waitFor()

    check(`[${role}] header pencil removed from Interested properties`, (await section.locator('.panel-head .icon-btn').count()) === 0)
    check(`[${role}] other cards keep their header pencil`, (await page.locator('.info-card .panel-head .icon-btn').count()) === 3)
    check(`[${role}] pencil shown on the property`, (await cards.first().getByRole('button', { name: 'Edit Marina Vista · Tower 2' }).count()) === 1)
    const cardBox = await cards.first().boundingBox()
    const penBox = await cards.first().locator('.property-edit').boundingBox()
    check(`[${role}] pencil sits at the right end of the card`, cardBox.x + cardBox.width - (penBox.x + penBox.width) < 16, `${Math.round(cardBox.x + cardBox.width - penBox.x - penBox.width)}px from edge`)
    if (role === 'Manager') await section.screenshot({ path: `${OUT}/property-light.png` })

    // Edit the existing property
    await cards.first().locator('.property-edit').click()
    check(`[${role}] pencil opens the editor titled "Edit property or project"`, (await modal.locator('h2').textContent()) === 'Edit property or project')
    const inputs = modal.locator('input')
    check(`[${role}] editor is pre-filled`, (await inputs.nth(0).inputValue()) === 'Marina Vista · Tower 2' && (await inputs.nth(1).inputValue()) === '2 BR · 1,148 sq ft · Emaar' && (await inputs.nth(2).inputValue()) === 'AED 2,480,000')
    check(`[${role}] save button reads "Save changes"`, (await modal.getByRole('button', { name: 'Save changes' }).count()) === 1)
    await inputs.nth(0).fill('Marina Vista · Tower 3')
    await inputs.nth(2).fill('AED 2,650,000')
    await modal.getByRole('button', { name: 'Save changes' }).click()
    check(`[${role}] edit saved in place (no duplicate)`, (await cards.count()) === 1 && (await cards.first().textContent()).includes('Marina Vista · Tower 3') && (await cards.first().textContent()).includes('AED 2,650,000'), (await cards.first().textContent()))

    // Cancelled edit leaves it unchanged
    await cards.first().locator('.property-edit').click()
    await modal.locator('input').nth(2).fill('AED 1')
    await modal.getByRole('button', { name: 'Cancel' }).click()
    check(`[${role}] cancelled edit changes nothing`, (await cards.first().textContent()).includes('AED 2,650,000'))

    // Add via the bottom link
    await section.getByRole('button', { name: /Add property or project/ }).click()
    check(`[${role}] bottom link opens a blank "Add" form`, (await modal.locator('h2').textContent()) === 'Add property or project' && (await modal.locator('input').nth(0).inputValue()) === '' && (await modal.getByRole('button', { name: 'Add property' }).count()) === 1)
    await modal.locator('input').nth(0).fill('Creek Beach · Savanna')
    await modal.locator('input').nth(2).fill('AED 1,900,000')
    await modal.getByRole('button', { name: 'Add property' }).click()
    check(`[${role}] new property added with its own pencil`, (await cards.count()) === 2 && (await cards.nth(1).getByRole('button', { name: 'Edit Creek Beach · Savanna' }).count()) === 1)

    // Edit the second one only
    await cards.nth(1).locator('.property-edit').click()
    check(`[${role}] second pencil loads the second property`, (await modal.locator('input').nth(0).inputValue()) === 'Creek Beach · Savanna')
    await modal.locator('input').nth(1).fill('3 BR · 1,820 sq ft · Emaar')
    await modal.getByRole('button', { name: 'Save changes' }).click()
    const t0 = await cards.nth(0).textContent(), t1 = await cards.nth(1).textContent()
    check(`[${role}] only the edited property changed`, t0.includes('Marina Vista · Tower 3') && t1.includes('3 BR · 1,820 sq ft') && (await cards.count()) === 2)

    // Empty name is rejected
    await cards.nth(0).locator('.property-edit').click()
    await modal.locator('input').nth(0).fill('  ')
    await modal.getByRole('button', { name: 'Save changes' }).click()
    check(`[${role}] blank name is not saved`, (await modal.count()) === 1)
    await modal.getByRole('button', { name: 'Cancel' }).click()

    // Edits are kept when leaving and reopening the lead
    await page.getByRole('button', { name: /Back to leads/ }).click()
    await page.locator('.leads-table tbody tr').first().click()
    const kept = await page.locator('.info-card', { hasText: 'Interested properties' }).locator('.property-card').allTextContents()
    check(`[${role}] edits kept after reopening the lead`, kept.length === 2 && kept[0].includes('Tower 3'), kept.join(' | '))

    // Dark mode
    if (role === 'Manager') {
      await page.locator('.topbar-actions label').first().click()
      await page.waitForTimeout(400)
      await page.locator('.info-card', { hasText: 'Interested properties' }).screenshot({ path: `${OUT}/property-dark.png` })
      await page.locator('.topbar-actions label').first().click()
      await page.locator('.info-card', { hasText: 'Interested properties' }).screenshot({ path: `${OUT}/property-light-after.png` })
    }
    await ctx.close()
  }
  check('no browser errors', errors.length === 0, errors.slice(0, 3).join(' | '))
  await browser.close()
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`)
})().catch((e) => {
  console.error('TEST CRASH:', e.message.split('\n').slice(0, 8).join('\n'))
  process.exit(2)
})
