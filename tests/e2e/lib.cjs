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

module.exports = { BASE, OUTPUT_DIR, launchBrowser, assertLocalDatabase, connectDb }
