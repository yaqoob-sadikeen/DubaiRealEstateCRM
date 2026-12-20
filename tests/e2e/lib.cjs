// Shared settings for the browser (end-to-end) test suites.
const fs = require('fs')
const path = require('path')

/** The running app to test. */
const BASE = process.env.E2E_BASE_URL || 'http://localhost:3000'

/** Screenshots and temporary files (git-ignored). */
const OUTPUT_DIR = path.join(__dirname, '.output')
fs.mkdirSync(OUTPUT_DIR, { recursive: true })

/**
 * Headless browser: Microsoft Edge on Windows, Playwright's Chromium elsewhere (CI).
 * `args` adds browser switches, e.g. a fake camera.
 */
function launchBrowser(args = []) {
  const { chromium } = require('playwright')
  const channel = process.env.E2E_BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : '')
  return chromium.launch({ headless: true, args, ...(channel ? { channel } : {}) })
}

/**
 * MySQL connection for test fixtures. Sets the session to UTC like the app does
 * (src/db/index.ts), so CURRENT_TIMESTAMP defaults are UTC even when the MySQL
 * server runs in local time; otherwise "created today" rows can land tomorrow.
 */
async function connectDb() {
  const mysql = require('mysql2/promise')
  const db = await mysql.createConnection({ uri: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, timezone: 'Z' })
  await db.query("SET time_zone = '+00:00'")
  return db
}

/** Live suites create and delete test accounts: never let them near a hosted database. */
function assertLocalDatabase() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set (run with --env-file=.env.local).')
  const host = new URL(process.env.DATABASE_URL).hostname
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)) {
    throw new Error(`Refusing to run live tests against a non-local database (${host}).`)
  }
}

// --- Two-step sign-in (admins) ----------------------------------------------
// The fixtures enrol the test admin with this authenticator key and one
// recovery code, encrypted the same way as src/lib/mfa.ts (MFA_SECRET_KEY).
const crypto = require('crypto')
const TEST_MFA_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
const TEST_RECOVERY_CODE = 'test-code'

function base32Decode(text) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = 0
  let value = 0
  const out = []
  for (const char of text.replace(/=+$/, '')) {
    value = (value << 5) | alphabet.indexOf(char)
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(out)
}
function totpAt(secret, step) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const hmac = crypto.createHmac('sha1', base32Decode(secret)).update(counter).digest()
  const offset = hmac[hmac.length - 1] & 15
  return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0')
}
const derive = (purpose) => crypto.createHash('sha256').update(`${purpose}:${process.env.MFA_SECRET_KEY ?? ''}`).digest()
function sealMfaSecret(secret) {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', derive('mfa-secret'), iv)
  const body = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()])
  return `v1.${Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url')}`
}
const recoveryHash = (code) => crypto.createHash('sha256').update(`recovery:${code.toLowerCase().replace(/[^a-z0-9]/g, '')}`).digest('hex')

/**
 * A code the server will accept for this account now: each code works once, so
 * after the last used step, waiting for the next 30-second step if need be.
 */
async function nextTotpCode(email, secret = TEST_MFA_SECRET) {
  const db = await connectDb()
  try {
    const [[row]] = await db.query('SELECT mfa_last_step FROM users WHERE email = ?', [email])
    const current = Math.floor(Date.now() / 30000)
    const step = Math.max(current, (row?.mfa_last_step ?? -1) + 1)
    // The server accepts one step ahead; any further and we wait.
    if (step > current + 1) await new Promise((r) => setTimeout(r, (step - 1) * 30000 - Date.now() + 500))
    return totpAt(secret, step)
  } finally {
    await db.end()
  }
}

/**
 * After clicking "Sign in": waits for the app, or for the two-step screen
 * (admins), and enters the next code there. `ready` is what to wait for after.
 */
async function passTwoStep(page, email, ready = '.sidebar, .m-bottom-nav') {
  const form = page.getByRole('form', { name: 'Two-step sign-in' })
  await page.waitForSelector(`${ready}, form[aria-label="Two-step sign-in"]`, { timeout: 30000 })
  if (await form.count()) {
    await form.getByLabel('Two-step code').fill(await nextTotpCode(email))
    await form.getByRole('button', { name: /^Continue/ }).click()
    await page.waitForSelector(ready, { timeout: 30000 })
  }
}

/**
 * Accepts the app's "Are you sure?" dialog (src/components/confirm.tsx) whenever it
 * opens on this page, as page.on('dialog', (d) => d.accept()) did for the browser's
 * confirm box. Works on the current page and after reloads.
 */
async function autoConfirm(page) {
  const install = () => {
    if (window.__autoConfirm) return
    window.__autoConfirm = true
    new MutationObserver(() => {
      const ok = document.querySelector('[data-confirm-dialog] [data-confirm-ok]')
      if (ok) ok.click()
    }).observe(document, { childList: true, subtree: true })
  }
  await page.addInitScript(install)
  await page.evaluate(install).catch(() => {})
}

module.exports = {
  autoConfirm,
  BASE,
  OUTPUT_DIR,
  launchBrowser,
  assertLocalDatabase,
  connectDb,
  TEST_MFA_SECRET,
  TEST_RECOVERY_CODE,
  totpAt,
  sealMfaSecret,
  recoveryHash,
  nextTotpCode,
  passTwoStep,
}
