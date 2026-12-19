// Integration tests against the real MySQL test database: email from the CRM
// (with a stand-in mail server), the accountant's export and signed-in devices.

import { randomUUID } from 'crypto'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DbUser } from '@/db/schema'
import type { OutgoingEmail } from '@/lib/email'

const TEST_URL = process.env.TEST_DATABASE_URL
const testDbName = TEST_URL ? decodeURIComponent(new URL(TEST_URL).pathname.slice(1)) : ''
const enabled = Boolean(TEST_URL && testDbName.endsWith('_test'))
if (enabled) process.env.DATABASE_URL = TEST_URL

const session = vi.hoisted(() => ({ user: null as DbUser | null, sessionId: '' }))
vi.mock('@/lib/app-auth', () => ({
  getCurrentAppUser: async () => session.user,
  getSessionState: async () =>
    session.user ? { user: session.user, mfa: 'ok', sessionCookie: 'cookie', sessionId: session.sessionId } : null,
}))
vi.mock('@/lib/firebase-admin', () => ({ FIREBASE_SESSION_MS: 8 * 60 * 60 * 1000, revokeSessions: async () => undefined }))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '10.0.0.1' }),
  cookies: async () => ({ get: () => undefined }),
}))

type Db = typeof import('@/db')['db']
type Schema = typeof import('@/db/schema')

const fromBase64 = (base64: string) => Uint8Array.from(Buffer.from(base64, 'base64'))

describe.skipIf(!enabled)('email, accounts export and signed-in devices with a real database', () => {
  let db: Db
  let schema: Schema
  let email: typeof import('@/app/(frontend)/email-actions')
  let exporter: typeof import('@/app/(frontend)/export-actions')
  let sessionActions: typeof import('@/app/(frontend)/session-actions')
  let sessions: typeof import('@/lib/sessions')
  let mailer: typeof import('@/lib/email')
  let actions: typeof import('@/app/(frontend)/actions')
  const people = {} as Record<'admin' | 'manager' | 'agent' | 'otherManager' | 'otherAgent', DbUser>
  const teamA = randomUUID()
  const teamB = randomUUID()
  const sent: OutgoingEmail[] = []
  let mailResult: { ok: true; messageId: string } | { ok: false; error: string } = { ok: true, messageId: 'm1' }
  const as = (who: keyof typeof people, sessionId = '') => {
    session.user = people[who]
    session.sessionId = sessionId
  }

  beforeAll(async () => {
    process.env.SMTP_HOST = 'smtp.example.test'
    process.env.EMAIL_FROM = 'crm@svish.example'
    ;({ db } = await import('@/db'))
    schema = await import('@/db/schema')
    email = await import('@/app/(frontend)/email-actions')
    exporter = await import('@/app/(frontend)/export-actions')
    sessionActions = await import('@/app/(frontend)/session-actions')
    sessions = await import('@/lib/sessions')
    mailer = await import('@/lib/email')
    actions = await import('@/app/(frontend)/actions')
    mailer.setEmailSenderForTests(async (message) => {
      sent.push(message)
      return mailResult
    })
    const { migrate } = await import('drizzle-orm/mysql2/migrator')
    await migrate(db, { migrationsFolder: 'drizzle' })
  })

  const clear = async () => {
    await db.execute('SET FOREIGN_KEY_CHECKS = 0')
    for (const table of [
      'push_subscriptions',
      'user_sessions',
      'workspace_settings',
      'commission_payouts',
      'booking_payments',
      'deals',
      'audit_log',
      'activities',
      'leads',
      'users',
      'teams',
    ]) {
      await db.execute(`TRUNCATE TABLE ${table}`)
    }
    await db.execute('SET FOREIGN_KEY_CHECKS = 1')
  }

  afterAll(async () => {
    mailer.setEmailSenderForTests(null)
    delete process.env.SMTP_HOST
    delete process.env.EMAIL_FROM
    await clear()
    const pool = (db as unknown as { $client: { end: () => Promise<void> } }).$client
    await pool?.end?.()
  })

  beforeEach(async () => {
    await clear()
    sent.length = 0
    mailResult = { ok: true, messageId: 'm1' }
    await db.insert(schema.teams).values([
      { id: teamA, name: 'Team A' },
      { id: teamB, name: 'Team B' },
    ])
    for (const [key, role, teamId] of [
      ['admin', 'admin', teamA],
      ['manager', 'manager', teamA],
      ['agent', 'agent', teamA],
      ['otherManager', 'manager', teamB],
      ['otherAgent', 'agent', teamB],
    ] as const) {
      const id = randomUUID()
      await db.insert(schema.users).values({ id, email: `${key}@example.test`, name: `Person ${key}`, role, teamId, active: true, languages: [] })
      people[key] = (await db.select().from(schema.users).where(eq(schema.users.id, id)))[0]
    }
  })

  const addLead = async (over: Partial<Schema['leads']['$inferInsert']> = {}) => {
    const id = randomUUID()
    await db.insert(schema.leads).values({
      id,
      name: 'Priya Sharma',
      phone: '050 123 4567',
      phoneKey: '501234567',
      email: 'priya@example.com',
      source: 'Bayut',
      assignedAgentId: people.agent.id,
      teamId: teamA,
      ...over,
    })
    return id
  }

  it('sends email to a lead in scope, logs it and audits it without the content', async () => {
    const leadId = await addLead()
    const otherLead = await addLead({ assignedAgentId: people.otherAgent.id, teamId: teamB })
    const noEmail = await addLead({ email: null })

    as('agent')
    expect(await email.sendEmailAction(otherLead, { subject: 'Hi', body: 'Hello' })).toEqual({
      ok: false,
      error: 'This lead is not available to you.',
    })
    expect(await email.sendEmailAction(noEmail, { subject: 'Hi', body: 'Hello' })).toMatchObject({ ok: false })
    expect(await email.sendEmailAction(leadId, { subject: '  ', body: 'Hello' })).toEqual({ ok: false, error: 'Add a subject.' })
    expect(sent).toHaveLength(0)

    const result = await email.sendEmailAction(leadId, { subject: 'Your viewing\r\nBcc: x@y.z', body: 'Dear Priya,\n\nSee you.' })
    expect(result.ok).toBe(true)
    expect(sent).toEqual([
      {
        to: 'priya@example.com',
        subject: 'Your viewing Bcc: x@y.z',
        text: 'Dear Priya,\n\nSee you.',
        fromName: 'Person agent',
        replyTo: 'agent@example.test',
      },
    ])
    const [activity] = await db
      .select()
      .from(schema.activities)
      .where(and(eq(schema.activities.leadId, leadId), eq(schema.activities.type, 'email')))
    expect(activity).toMatchObject({ type: 'email', authorId: people.agent.id, summary: 'Email to Priya Sharma' })
    expect(activity.notes).toContain('Subject: Your viewing Bcc: x@y.z')
    const [entry] = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'email.send'))
    expect(entry.summary).toBe('Sent an email to Priya Sharma')
    expect(JSON.stringify(entry)).not.toContain('viewing')
    // A new lead moves to Contacted (automatic stage rule).
    const [lead] = await db.select().from(schema.leads).where(eq(schema.leads.id, leadId))
    expect(lead.stage).toBe('contacted')

    // A refusal from the mail server: nothing logged.
    mailResult = { ok: false, error: 'The email server refused this address. Check the client’s email.' }
    expect(await email.sendEmailAction(leadId, { subject: 'Again', body: 'Hello' })).toEqual({ ok: false, error: mailResult.error })
    expect(
      await db
        .select()
        .from(schema.activities)
        .where(and(eq(schema.activities.leadId, leadId), eq(schema.activities.type, 'email'))),
    ).toHaveLength(1)

    // Without SMTP settings, sending is off and the composer opens the email app.
    delete process.env.SMTP_HOST
    expect((await email.emailComposerAction()).ok && (await email.emailComposerAction())).toMatchObject({ data: { enabled: false } })
    expect(await email.sendEmailAction(leadId, { subject: 'Hi', body: 'Hello' })).toMatchObject({ ok: false })
    process.env.SMTP_HOST = 'smtp.example.test'
  })

  it('lets only the admin change email templates and settings', async () => {
    as('manager')
    expect(await email.saveEmailTemplatesAction([{ name: 'A', subject: 'B', body: 'C' }])).toMatchObject({ ok: false })
    expect(await email.emailSetupAction()).toMatchObject({ ok: false })
    expect(await email.sendTestEmailAction()).toMatchObject({ ok: false })

    as('admin')
    const before = await email.emailComposerAction()
    expect(before.ok && before.data.templates.length).toBeGreaterThan(1)
    const saved = await email.saveEmailTemplatesAction([{ name: 'Welcome', subject: 'Hello {client}', body: 'Dear {client}' }])
    expect(saved).toEqual({ ok: true, data: [{ id: 'email-1', name: 'Welcome', subject: 'Hello {client}', body: 'Dear {client}' }] })
    as('agent')
    expect(await email.emailComposerAction()).toEqual({ ok: true, data: { enabled: true, templates: saved.ok ? saved.data : [] } })

    as('admin')
    const setup = await email.emailSetupAction()
    expect(setup).toMatchObject({ ok: true, data: { connected: true, from: 'crm@svish.example', missing: [] } })
    expect(JSON.stringify(setup)).not.toContain('PASSWORD=')
    expect(await email.sendTestEmailAction()).toEqual({ ok: true, data: { to: 'admin@example.test' } })
    expect(sent.at(-1)).toMatchObject({ to: 'admin@example.test', subject: 'Test email from Svish Realty CRM' })
  })

  it('exports the accounts for managers (their team) and the admin, never agents', async () => {
    const closedAt = new Date('2026-12-10T08:00:00Z')
    const dealA = randomUUID()
    const dealB = randomUUID()
    await db.insert(schema.deals).values([
      {
        id: dealA,
        leadId: await addLead({ stage: 'won' }),
        title: 'Team A Marina 1204',
        stage: 'completed',
        priceAED: 2_000_000,
        commissionPct: 2,
        commissionAED: 40_000,
        agentSharePct: 50,
        commissionReceivedAED: 40_000,
        agentId: people.agent.id,
        teamId: teamA,
        closedAt,
      },
      {
        id: dealB,
        leadId: await addLead({ stage: 'won', assignedAgentId: people.otherAgent.id, teamId: teamB }),
        title: 'Team B Hills Villa',
        stage: 'completed',
        priceAED: 5_000_000,
        commissionPct: 2,
        commissionAED: 100_000,
        agentSharePct: 50,
        commissionReceivedAED: 0,
        agentId: people.otherAgent.id,
        teamId: teamB,
        closedAt,
      },
    ])
    await db.insert(schema.commissionPayouts).values({
      dealId: dealA,
      agentId: people.agent.id,
      teamId: teamA,
      amountAED: 5_000,
      paidAt: new Date('2026-12-12T08:00:00Z'),
      reference: 'TRF-77',
    })

    as('agent')
    expect(await exporter.accountingExportAction('2026-12')).toMatchObject({ ok: false })
    as('manager')
    expect(await exporter.accountingExportAction('2026-13')).toEqual({ ok: false, error: 'Choose a month or a year.' })
    const mine = await exporter.accountingExportAction('2026-12')
    expect(mine).toMatchObject({ ok: true, data: { filename: 'svish-accounts-2026-12.xlsx', deals: 1, payouts: 1 } })
    const text = mine.ok ? Buffer.from(fromBase64(mine.data.base64)).toString('utf8') : ''
    expect(text).toContain('Team A Marina 1204')
    expect(text).toContain('TRF-77')
    expect(text).not.toContain('Team B Hills Villa')

    as('admin')
    const all = await exporter.accountingExportAction('2026')
    expect(all).toMatchObject({ ok: true, data: { deals: 2 } })
    expect(all.ok && Buffer.from(fromBase64(all.data.base64)).toString('utf8')).toContain('Team B Hills Villa')
    const entries = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'export.accounts'))
    expect(entries.map((entry) => entry.summary).sort()).toEqual([
      'Downloaded the accounts for 2026 (2 deals closed, 1 payout)',
      'Downloaded the accounts for December 2026 (1 deal closed, 1 payout)',
    ])
  })

  it('lists signed-in devices and signs others out, stopping their notifications', async () => {
    const phone = await sessions.recordSession(
      people.agent.id,
      'cookie-phone',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
      '94.200.1.2',
    )
    const laptop = await sessions.recordSession(people.agent.id, 'cookie-laptop', 'Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36', null)
    const tablet = await sessions.recordSession(people.agent.id, 'cookie-tablet', 'Mozilla/5.0 (Linux; Android 15) Chrome/140.0', null)
    const elsewhere = await sessions.recordSession(people.otherAgent.id, 'cookie-other', '', null)
    // Expired rows are cleared on the next sign-in.
    await db.update(schema.userSessions).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.userSessions.id, tablet))
    const pushFor = (sessionId: string | null, n: number) => ({
      userId: people.agent.id,
      endpoint: `https://fcm.googleapis.com/fcm/send/${n}`,
      endpointHash: `hash-${n}`.padEnd(64, '0'),
      p256dh: 'key',
      auth: 'auth',
      sessionId,
    })
    await db.insert(schema.pushSubscriptions).values([pushFor(phone, 1), pushFor(laptop, 2), pushFor(null, 3)])

    as('agent', laptop)
    const listed = await sessionActions.listSessionsAction()
    expect(listed.ok && listed.data.map((d) => [d.device, d.current, d.ip])).toEqual([
      ['Chrome on Windows', true, ''],
      ['Safari on iPhone', false, '94.200.1.2'],
    ])
    expect(await sessionActions.endSessionAction(laptop)).toMatchObject({ ok: false })
    expect(await sessionActions.endSessionAction(elsewhere)).toMatchObject({ ok: true })
    expect(await db.select().from(schema.userSessions).where(eq(schema.userSessions.id, elsewhere))).toHaveLength(1)

    const ended = await sessionActions.endSessionAction(phone)
    expect(ended.ok && ended.data.map((d) => d.device)).toEqual(['Chrome on Windows'])
    const pushes = await db.select().from(schema.pushSubscriptions)
    expect(pushes.map((p) => p.endpoint).sort()).toEqual(['https://fcm.googleapis.com/fcm/send/2', 'https://fcm.googleapis.com/fcm/send/3'])
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'auth.session_end'))).length).toBe(1)

    // A new sign-in, then "Sign out all other devices" keeps only this one.
    const second = await sessions.recordSession(people.agent.id, 'cookie-second', '', null)
    expect(await db.select().from(schema.userSessions).where(eq(schema.userSessions.id, tablet))).toHaveLength(0)
    const others = await sessionActions.endOtherSessionsAction()
    expect(others).toMatchObject({ ok: true, data: { ended: 1 } })
    const left = await db.select().from(schema.userSessions).where(eq(schema.userSessions.userId, people.agent.id))
    expect(left.map((row) => row.id)).toEqual([laptop])
    expect(second).not.toBe(laptop)

    // Signing out on this device removes only its row.
    await sessions.endSessionByCookie('cookie-laptop')
    expect(await db.select().from(schema.userSessions).where(eq(schema.userSessions.userId, people.agent.id))).toHaveLength(0)
    expect(await db.select().from(schema.userSessions).where(eq(schema.userSessions.id, elsewhere))).toHaveLength(1)
  })

  it('lets the admin sign someone out everywhere, and deactivating does it too', async () => {
    const one = await sessions.recordSession(people.agent.id, 'a1', '', null)
    await sessions.recordSession(people.agent.id, 'a2', '', null)
    await db.insert(schema.pushSubscriptions).values({
      userId: people.agent.id,
      endpoint: 'https://fcm.googleapis.com/fcm/send/old',
      endpointHash: 'old'.padEnd(64, '0'),
      p256dh: 'key',
      auth: 'auth',
      sessionId: null,
    })
    as('manager')
    expect(await sessionActions.signOutEverywhereAction(people.agent.id)).toMatchObject({ ok: false })
    as('admin', 'admin-session')
    expect(await sessionActions.signOutEverywhereAction(people.admin.id)).toMatchObject({ ok: false })
    expect(await sessionActions.signOutEverywhereAction(people.agent.id)).toEqual({ ok: true, data: { ended: 2 } })
    expect(await db.select().from(schema.userSessions).where(eq(schema.userSessions.userId, people.agent.id))).toHaveLength(0)
    expect(await db.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, people.agent.id))).toHaveLength(0)
    const [entry] = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'auth.sign_out_everywhere'))
    expect(entry).toMatchObject({ entityId: people.agent.id, summary: 'Signed Person agent out on every device (2 signed in)' })
    expect(one).toBeTruthy()

    await sessions.recordSession(people.manager.id, 'm1', '', null)
    expect((await actions.updateStaffAction(people.manager.id, 'Manager', false)).ok).toBe(true)
    expect(await db.select().from(schema.userSessions).where(eq(schema.userSessions.userId, people.manager.id))).toHaveLength(0)
  })
})
