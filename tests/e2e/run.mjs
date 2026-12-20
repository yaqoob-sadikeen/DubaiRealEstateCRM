// Runs the browser test suites against a running app.
//
//   npm run test:e2e         demo suites (no database or Firebase account needed)
//   npm run test:e2e:live    demo + live suites (local MySQL + Firebase from .env.local)
//
// Start the app first (npm run dev). Live suites create temporary test accounts
// (in Firebase and the local database) and delete them afterwards.

import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const BASE = process.env.E2E_BASE_URL || 'http://localhost:3000'
const live = process.argv.includes('--live')

const DEMO = [
  'demo-roles.cjs',
  'demo-due-dates.cjs',
  'demo-theme.cjs',
  'demo-stat-cards.cjs',
  'demo-team-cards.cjs',
  'demo-properties.cjs',
  'demo-country-picker.cjs',
  'demo-contrast.cjs',
  'demo-brand.cjs',
  'demo-layout.cjs',
  'demo-mobile-day.cjs',
  'demo-profile.cjs',
  'demo-ownership.cjs',
  'demo-hierarchy.cjs',
  'demo-share-portals.cjs',
  'demo-stage-automation.cjs',
  'demo-insights.cjs',
  'demo-ui-pieces.cjs',
  'demo-archive-contact.cjs',
  'demo-payouts-calendar.cjs',
  'demo-email-export.cjs',
  'demo-experience.cjs',
  'demo-pages.cjs',
]
// Each live suite starts from fresh test accounts.
const LIVE = ['live-permissions.cjs', 'live-workflows.cjs', 'live-realestate.cjs', 'live-deals.cjs', 'live-notifications.cjs', 'live-profile.cjs', 'live-portals.cjs', 'live-stages.cjs', 'live-insights.cjs', 'live-extras.cjs', 'live-devices-email.cjs', 'live-experience.cjs', 'live-pages.cjs']

function run(file, args = []) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(here, file), ...args], {
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    child.stdout.on('data', (chunk) => (output += chunk))
    child.stderr.on('data', (chunk) => (output += chunk))
    child.on('close', (code) => resolve({ code, output }))
  })
}

const summaryLine = (output) =>
  output.split('\n').find((line) => /checks passed|passed, \d+ failed/.test(line))?.trim() ?? 'no summary'

async function main() {
  try {
    const response = await fetch(BASE, { signal: AbortSignal.timeout(60_000) })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
  } catch (error) {
    console.error(`The app isn't reachable at ${BASE} (${error.message}). Start it with "npm run dev" first.`)
    process.exit(1)
  }

  const results = []
  const report = async (file, args) => {
    process.stdout.write(`${file.padEnd(28)} `)
    const { code, output } = await run(file, args)
    // Some suites exit 0 even with a failed check, so read their summary too.
    const summary = summaryLine(output)
    const ratio = summary.match(/(\d+)\/(\d+) checks passed/)
    const ok = code === 0 && (!ratio || ratio[1] === ratio[2]) && !/\b[1-9]\d* failed/.test(summary)
    console.log(`${ok ? 'ok    ' : 'FAILED'}  ${summary}`)
    if (!ok) console.log(output.split('\n').filter((line) => /FAIL|Error|CRASH/.test(line)).slice(0, 15).join('\n'))
    results.push(ok)
  }

  for (const file of DEMO) await report(file)
  if (live) {
    for (const file of LIVE) {
      const setup = await run('live-fixtures.cjs', ['setup'])
      if (setup.code !== 0) {
        console.log(`Could not create test accounts:\n${setup.output}`)
        results.push(false)
        continue
      }
      await report(file)
    }
    const teardown = await run('live-fixtures.cjs', ['teardown'])
    console.log(teardown.code === 0 ? 'Test accounts removed.' : `Cleanup failed:\n${teardown.output}`)
  }

  const failed = results.filter((ok) => !ok).length
  console.log(failed ? `\n${failed} suite(s) failed.` : `\nAll ${results.length} suites passed.`)
  process.exit(failed ? 1 : 0)
}

main()
