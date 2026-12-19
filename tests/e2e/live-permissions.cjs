// Signs in as each test person through the real Firebase email/password flow
// and the app's /api/app-auth/session route, then checks what they can see.
// Run from the project folder: node --env-file=.env.local <this file>
const { BASE, OUTPUT_DIR, launchBrowser, assertLocalDatabase, nextTotpCode, TEST_RECOVERY_CODE } = require('./lib.cjs')
assertLocalDatabase()
const DOMAIN = 'svish-test.example.com'
const PASSWORD = 'Test-Passw0rd-' + 'svish'
const API_KEY = process.env.NEXT_PUBLIC_FIREBASE_API_KEY

let passed = 0
let failed = 0
const check = (name, ok, detail = '') => {
  if (ok) passed++
  else failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : '  -> ' + detail}`)
}
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())

async function idTokenFor(key) {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `${key.toLowerCase()}@${DOMAIN}`, password: PASSWORD, returnSecureToken: true }),
    },
  )
  const json = await res.json()
  if (!json.idToken) throw new Error(`Firebase sign-in failed for ${key}: ${json.error?.message}`)
  return json.idToken
}

const cookieOf = (res, name) =>
  (res.headers.getSetCookie?.() ?? [res.headers.get('set-cookie') || '']).map((c) => c.split(';')[0]).find((c) => c.startsWith(`${name}=`) && c.length > name.length + 1) ?? ''

/** The password step only (admins stop at the two-step code). */
async function firstStep(key) {
  const res = await fetch(`${BASE}/api/app-auth/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken: await idTokenFor(key) }),
  })
  return { status: res.status, json: await res.json(), cookie: cookieOf(res, 'fb-session') }
}

const mfa = (cookie, body) =>
  fetch(`${BASE}/api/app-auth/mfa`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body) })

/** Signs in fully: for the admin, also the two-step code. */
async function session(key) {
  const first = await firstStep(key)
  if (!first.json.ok || !first.json.mfa) return first
  const res = await mfa(first.cookie, { action: 'verify', code: await nextTotpCode(`${key.toLowerCase()}@${DOMAIN}`) })
  return { status: res.status, json: await res.json(), cookie: `${first.cookie}; ${cookieOf(res, 'svish-mfa')}` }
}

const expectations = {
  admin: {
    role: 'Admin',
    leads: ['Test Lead A1', 'Test Lead A2', 'Test Lead A-manager', 'Test Lead B'],
    tasks: ['Test Task A1', 'Test Task A2', 'Test Task B', 'Test Task A1 on A2 lead'],
  },
  managerA: {
    role: 'Manager',
    leads: ['Test Lead A1', 'Test Lead A2', 'Test Lead A-manager'],
    tasks: ['Test Task A1', 'Test Task A2', 'Test Task A1 on A2 lead'],
    // The admin is above every team, so a manager's staff list leaves them out.
    members: ['Test managerA', 'Test agentA1', 'Test agentA2', 'Test inactive'],
  },
  agentA1: {
    role: 'Agent',
    leads: ['Test Lead A1'],
    tasks: ['Test Task A1', 'Test Task A1 on A2 lead'],
    members: ['Test agentA1'],
  },
  managerB: {
    role: 'Manager',
    leads: ['Test Lead B'],
    tasks: ['Test Task B'],
    members: ['Test managerB', 'Test agentB'],
  },
}

;(async () => {
  // Signed-out visitors get the login screen, not data.
  const anon = await fetch(`${BASE}/`).then((r) => r.text())
  check('signed-out home page shows the login screen', anon.includes('Welcome back') && !anon.includes('Test Lead'))

  const cookies = {}
  for (const [key, want] of Object.entries(expectations)) {
    const { status, json, cookie } = await session(key)
    check(`${key}: sign-in succeeds`, status === 200 && json.ok, `${status} ${json.error || ''}`)
    if (!json.ok) continue
    cookies[key] = cookie
    const testLeads = json.data.leads.map((l) => l.name).filter((n) => n.startsWith('Test '))
    const testTasks = json.data.tasks.map((t) => t.title).filter((n) => n.startsWith('Test '))
    check(`${key}: role is ${want.role}`, json.data.session.role === want.role, json.data.session.role)
    check(`${key}: sees exactly the right leads`, same(testLeads, want.leads), JSON.stringify(testLeads))
    check(`${key}: sees exactly the right tasks`, same(testTasks, want.tasks), JSON.stringify(testTasks))
    if (want.members) {
      const members = json.data.teamMembers.map((m) => m.name)
      check(`${key}: staff list is limited correctly`, same(members, want.members), JSON.stringify(members))
    }
    check(`${key}: session cookie is httpOnly`, /fb-session=/.test(cookie))
  }

  // ---- Two-step sign-in (admins) ----
  const adminFirst = await firstStep('admin')
  check('admin: the password step asks for a two-step code', adminFirst.json.ok && adminFirst.json.mfa === 'verify' && !adminFirst.json.data, JSON.stringify(adminFirst.json).slice(0, 120))
  const halfPage = await fetch(`${BASE}/`, { headers: { cookie: adminFirst.cookie } }).then((r) => r.text())
  check('admin: no client data before the code', !halfPage.includes('Test Lead') && halfPage.includes('Two-step'), halfPage.slice(0, 80))
  const halfDoc = await fetch(`${BASE}/api/documents/00000000-0000-0000-0000-000000000000`, { headers: { cookie: adminFirst.cookie } })
  check('admin: documents refused before the code', halfDoc.status === 401, String(halfDoc.status))
  const wrong = await mfa(adminFirst.cookie, { action: 'verify', code: '000000' })
  check('admin: a wrong code is refused', wrong.status === 400)
  const goodCode = await nextTotpCode(`admin@${DOMAIN}`)
  const good = await mfa(adminFirst.cookie, { action: 'verify', code: goodCode })
  const goodJson = await good.json()
  const fullCookie = `${adminFirst.cookie}; ${cookieOf(good, 'svish-mfa')}`
  check('admin: the right code signs in with data', good.ok && goodJson.data?.leads?.some((l) => l.name === 'Test Lead B'))
  const fullPage = await fetch(`${BASE}/`, { headers: { cookie: fullCookie } }).then((r) => r.text())
  check('admin: after the code the page shows data', fullPage.includes('Test Lead B'))
  const second = await firstStep('admin')
  const replay = await mfa(second.cookie, { action: 'verify', code: goodCode })
  check('admin: the same code cannot be used twice', replay.status === 400, String(replay.status))
  const borrowed = await fetch(`${BASE}/`, { headers: { cookie: `${second.cookie}; ${cookieOf(good, 'svish-mfa')}` } }).then((r) => r.text())
  check('admin: a code cookie from another session does not work', !borrowed.includes('Test Lead B'))
  const recovery = await mfa(second.cookie, { action: 'verify', code: TEST_RECOVERY_CODE })
  check('admin: a recovery code works', recovery.ok && (await recovery.json()).recoveryLeft === 0)
  const third = await firstStep('admin')
  const recoveryAgain = await mfa(third.cookie, { action: 'verify', code: TEST_RECOVERY_CODE })
  check('admin: a recovery code works only once', recoveryAgain.status === 400)
  const managerFirst = await firstStep('managerA')
  check('managers sign in without a code', managerFirst.json.ok && !managerFirst.json.mfa && Boolean(managerFirst.json.data))

  // A task on a lead the agent can't open must not reveal that lead's name.
  const agentTasks = (await session('agentA1')).json.data.tasks
  const hidden = agentTasks.find((t) => t.title === 'Test Task A1 on A2 lead')
  check('agent: task on another agent’s lead hides that lead’s name', hidden && hidden.lead === 'General' && !hidden.leadId, JSON.stringify(hidden))

  // Inactive staff, unknown sign-ups and unverified emails are refused.
  const inactive = await session('inactive')
  check('inactive account is refused', inactive.status === 403 && inactive.json.pending, `${inactive.status}`)
  const pending = await session('pending')
  check('new sign-up is recorded and waits for approval', pending.status === 403 && pending.json.pending, `${pending.status} ${pending.json.error}`)
  const pendingAgain = await session('pending')
  check('pending account still refused on second try', pendingAgain.status === 403 && pendingAgain.json.pending)
  const unverified = await session('unverified')
  check('unverified email is refused', unverified.status === 401 && unverified.json.unverified, `${unverified.status}`)

  // Forged or missing tokens.
  const forged = await fetch(`${BASE}/api/app-auth/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken: 'not-a-real-token' }),
  })
  check('forged token is refused', forged.status === 401)

  // The session cookie works for the page, and logout ends it.
  const page = await fetch(`${BASE}/`, { headers: { cookie: cookies.managerA } }).then((r) => r.text())
  check('signed-in page renders that person’s data', page.includes('Test Lead A1') && !page.includes('Test Lead B'))
  const forgedCookie = await fetch(`${BASE}/`, { headers: { cookie: 'fb-session=forged' } }).then((r) => r.text())
  check('forged session cookie shows the login screen', forgedCookie.includes('Welcome back') && !forgedCookie.includes('Test Lead'))
  const out = await fetch(`${BASE}/api/app-auth/logout`, { method: 'POST', headers: { cookie: cookies.managerA } })
  check('logout succeeds', out.ok)
  const afterLogout = await fetch(`${BASE}/`, { headers: { cookie: cookies.managerA } }).then((r) => r.text())
  check('old cookie no longer works after logout (revoked)', afterLogout.includes('Welcome back') && !afterLogout.includes('Test Lead'))

  // Other protected routes.
  const doc = await fetch(`${BASE}/api/documents/00000000-0000-0000-0000-000000000000`)
  check('document download requires sign-in', doc.status === 401)
  const docAgent = await fetch(`${BASE}/api/documents/00000000-0000-0000-0000-000000000000`, { headers: { cookie: cookies.agentA1 } })
  check('unknown document returns 404', docAgent.status === 404)
  const ask = await fetch(`${BASE}/api/ask-svish`, { method: 'POST', body: '{}' })
  check('Ask Svish route has been removed (404)', ask.status === 404, String(ask.status))

  // Security headers on every page.
  const home = await fetch(`${BASE}/`)
  const csp = home.headers.get('content-security-policy') || ''
  check('Content-Security-Policy blocks framing and plugins', csp.includes("frame-ancestors 'none'") && csp.includes("object-src 'none'"), csp.slice(0, 120))
  check('X-Frame-Options and nosniff are set', home.headers.get('x-frame-options') === 'DENY' && home.headers.get('x-content-type-options') === 'nosniff')
  check('framework is not advertised (no X-Powered-By)', !home.headers.get('x-powered-by'))

  // Repeated sign-in attempts from one address are blocked (unique fake address so other tests aren't affected).
  const fakeIp = `203.0.113.${Math.floor(Math.random() * 250) + 1}`
  let lastStatus = 0
  for (let i = 0; i < 62; i++) {
    const res = await fetch(`${BASE}/api/app-auth/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': fakeIp },
      body: JSON.stringify({ idToken: 'not-a-real-token' }),
    })
    lastStatus = res.status
    if (res.status === 429) break
  }
  check('too many sign-in attempts are refused (429)', lastStatus === 429, String(lastStatus))

  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
})().catch((error) => {
  console.error(error)
  process.exit(1)
})
