// Integration tests against the real MySQL test database for the experience
// round: @mentions, quiet hours, moving overdue items, automatic follow-ups,
// new sign-in alerts ("This wasn't me") and System health.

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
vi.mock('@/lib/firebase-admin', () => ({
  FIREBASE_SESSION_MS: 8 * 60 * 60 * 1000,
  revokeSessions: async () => undefined,
  isFirebaseServerConfigured: () => true,
}))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '10.0.0.1' }),
  cookies: async () => ({ get: () => undefined }),
}))

type Db = typeof import('@/db')['db']
type Schema = typeof import('@/db/schema')

/** A moment given in Dubai time (UTC+4). */
const dubai = (local: string) => new Date(`${local}+04:00`)
const DAY = 24 * 60 * 60 * 1000
const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

describe.skipIf(!enabled)('experience round with a real database', () => {
  let db: Db
  let schema: Schema
  let actions: typeof import('@/app/(frontend)/actions')
  let pushActions: typeof import('@/app/(frontend)/push-actions')
  let schedule: typeof import('@/app/(frontend)/schedule-actions')
  let followUpActions: typeof import('@/app/(frontend)/follow-up-actions')
  let health: typeof import('@/app/(frontend)/health-actions')
  let sessionActions: typeof import('@/app/(frontend)/session-actions')
  let sessions: typeof import('@/lib/sessions')
  let alerts: typeof import('@/lib/sign-in-alerts')
  let runner: typeof import('@/lib/follow-up-runner')
  let push: typeof import('@/lib/push')
  let mailer: typeof import('@/lib/email')
  let crmData: typeof import('@/lib/crm-data')
  let mentionActions: typeof import('@/app/(frontend)/mention-actions')
  const people = {} as Record<'admin' | 'manager' | 'agent' | 'otherManager' | 'otherAgent', DbUser>
  const teamA = randomUUID()
  const teamB = randomUUID()
  const pushed: Array<{ endpoint: string; body: string }> = []
  const mailed: OutgoingEmail[] = []
  const as = (who: keyof typeof people, sessionId = '') => {
    session.user = people[who]
    session.sessionId = sessionId
  }

  beforeAll(async () => {
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = 'test-public'
    process.env.VAPID_PRIVATE_KEY = 'test-private'
    ;({ db } = await import('@/db'))
    schema = await import('@/db/schema')
    actions = await import('@/app/(frontend)/actions')
    pushActions = await import('@/app/(frontend)/push-actions')
    schedule = await import('@/app/(frontend)/schedule-actions')
    followUpActions = await import('@/app/(frontend)/follow-up-actions')
    health = await import('@/app/(frontend)/health-actions')
    sessionActions = await import('@/app/(frontend)/session-actions')
    sessions = await import('@/lib/sessions')
    alerts = await import('@/lib/sign-in-alerts')
    runner = await import('@/lib/follow-up-runner')
    push = await import('@/lib/push')
    mailer = await import('@/lib/email')
    crmData = await import('@/lib/crm-data')
    mentionActions = await import('@/app/(frontend)/mention-actions')
    push.setPushSenderForTests(async (target, body) => {
      pushed.push({ endpoint: target.endpoint, body })
    })
    mailer.setEmailSenderForTests(async (message) => {
      mailed.push(message)
      return { ok: true, messageId: 'm1' }
    })
    const { migrate } = await import('drizzle-orm/mysql2/migrator')
    await migrate(db, { migrationsFolder: 'drizzle' })
  })

  const clear = async () => {
    await db.execute('SET FOREIGN_KEY_CHECKS = 0')
    for (const table of [
      'lead_mentions',
      'follow_up_runs',
      'known_devices',
      'service_status',
      'push_deliveries',
      'push_subscriptions',
      'user_sessions',
      'workspace_settings',
      'crm_tasks',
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
    push.setPushSenderForTests(null)
    mailer.setEmailSenderForTests(null)
    delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
    delete process.env.VAPID_PRIVATE_KEY
    delete process.env.SMTP_HOST
    delete process.env.EMAIL_FROM
    await clear()
    const pool = (db as unknown as { $client: { end: () => Promise<void> } }).$client
    await pool?.end?.()
  })

  beforeEach(async () => {
    await clear()
    pushed.length = 0
    mailed.length = 0
    delete process.env.SMTP_HOST
    delete process.env.EMAIL_FROM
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
      await db.insert(schema.pushSubscriptions).values({
        userId: id,
        endpoint: `https://fcm.googleapis.com/fcm/send/${key}`,
        endpointHash: randomUUID().replace(/-/g, '').padEnd(64, '0'),
        p256dh: 'key',
        auth: 'auth',
      })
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
      stage: 'contacted',
      assignedAgentId: people.agent.id,
      teamId: teamA,
      ...over,
    })
    return id
  }

  it('records @mentions of people who can open the lead and tells them, without the note', async () => {
    const leadId = await addLead()
    as('agent')
    const saved = await actions.saveActivityAction(
      leadId,
      'note',
      '@Person manager please call him before 5. cc @Person admin and @Person otherManager',
    )
    expect(saved.ok).toBe(true)
    await settle()
    const rows = await db.select().from(schema.leadMentions).where(eq(schema.leadMentions.leadId, leadId))
    expect(rows.map((row) => row.userId).sort()).toEqual([people.admin.id, people.manager.id].sort())
    const toManager = pushed.filter((item) => item.endpoint.endsWith('/manager'))
    expect(toManager).toHaveLength(1)
    expect(JSON.parse(toManager[0].body)).toMatchObject({ title: 'Person agent mentioned you', body: 'In a note on Priya Sharma' })
    expect(pushed.some((item) => item.endpoint.endsWith('/otherManager'))).toBe(false)
    const [entry] = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'lead.mention'))
    expect(entry.summary).not.toContain('before 5')
    const forManager = await crmData.loadMentions(people.manager)
    expect(forManager).toEqual([
      expect.objectContaining({ leadId, leadName: 'Priya Sharma', by: 'Person agent', excerpt: expect.stringContaining('call him before 5') }),
    ])
    expect(await crmData.loadMentions(people.otherManager)).toEqual([])
  })

  it('tells an agent who can be mentioned on their lead (names and roles only)', async () => {
    const leadId = await addLead()
    as('agent')
    const result = await mentionActions.mentionableAction(leadId)
    expect(result).toEqual({
      ok: true,
      data: [
        { id: people.admin.id, name: 'Person admin', role: 'Admin' },
        { id: people.manager.id, name: 'Person manager', role: 'Manager' },
      ],
    })
    // Not for a lead they can't open.
    const otherLead = await addLead({ assignedAgentId: people.otherAgent.id, teamId: teamB })
    expect((await mentionActions.mentionableAction(otherLead)).ok).toBe(false)
  })

  it('keeps quiet hours, except for new leads and security alerts', async () => {
    as('manager')
    const saved = await pushActions.saveQuietHoursAction({ on: true, from: '22:00', to: '07:00', daysOff: [5] })
    expect(saved).toEqual({ ok: true, data: { on: true, from: '22:00', to: '07:00', daysOff: [5] } })
    expect((await pushActions.saveQuietHoursAction({ on: true, from: '09:00', to: '09:00', daysOff: [] })).ok).toBe(false)
    const night = dubai('2026-12-21T23:30:00')
    const payload = { title: 'T', body: 'B', url: '/' }
    expect(await push.sendPush([people.manager.id], payload, { kind: 'reminders', now: night })).toBe(0)
    expect(await push.sendPush([people.manager.id], payload, { kind: 'assignments', urgent: true, now: night })).toBe(1)
    expect(await push.sendPush([people.manager.id], payload, { kind: 'security', now: night })).toBe(1)
    expect(await push.sendPush([people.manager.id], payload, { kind: 'reminders', now: dubai('2026-12-21T12:00:00') })).toBe(1)
    // Friday is a day off.
    expect(await push.sendPush([people.manager.id], payload, { kind: 'reminders', now: dubai('2026-12-25T12:00:00') })).toBe(0)
    // A keyed reminder skipped in quiet hours is not marked as sent.
    await push.sendPush([people.manager.id], payload, { kind: 'summary', key: 'summary:x', now: night })
    expect(await push.sendPush([people.manager.id], payload, { kind: 'summary', key: 'summary:x', now: dubai('2026-12-22T09:00:00') })).toBe(1)
  })

  it('moves only the person’s own overdue tasks and follow-ups to tomorrow', async () => {
    const past = new Date(Date.now() - 2 * DAY)
    const mine = randomUUID()
    const theirs = randomUUID()
    const future = randomUUID()
    await db.insert(schema.crmTasks).values([
      { id: mine, title: 'Mine', assigneeId: people.agent.id, teamId: teamA, dueAt: past },
      { id: theirs, title: 'Theirs', assigneeId: people.manager.id, teamId: teamA, dueAt: past },
      { id: future, title: 'Later', assigneeId: people.agent.id, teamId: teamA, dueAt: new Date(Date.now() + 3 * DAY) },
    ])
    const leadId = await addLead({ nextFollowUp: past })
    as('agent')
    const result = await schedule.moveOverdueToTomorrowAction({ taskIds: [mine, theirs, future], leadIds: [leadId] })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.tasks.map((task) => task.id)).toEqual([mine])
    expect(result.data.leads.map((lead) => lead.id)).toEqual([leadId])
    expect(result.data.message).toBe('1 task and 1 follow-up moved to tomorrow')
    const [moved] = await db.select().from(schema.crmTasks).where(eq(schema.crmTasks.id, mine))
    expect(moved.dueAt.getTime()).toBeGreaterThan(Date.now())
    const [untouched] = await db.select().from(schema.crmTasks).where(eq(schema.crmTasks.id, theirs))
    expect(untouched.dueAt.getTime()).toBe(past.getTime())
  })

  it('follows up automatically until the client replies, each step once', async () => {
    const first = dubai('2026-12-10T10:00:00')
    await db.insert(schema.workspaceSettings).values({
      key: 'follow_up_sequence',
      value: { on: true, since: '2026-12-01T00:00:00.000Z', steps: [{ id: 'day-2', day: 2, action: 'remind', templateId: null }] },
    })
    const quiet = await addLead({ name: 'No Reply' })
    const replied = await addLead({ name: 'Replied', phone: '050 000 0001', phoneKey: '500000001' })
    await db.insert(schema.activities).values([
      { summary: 'Call logged', type: 'call', notes: 'No answer', occurredAt: first, leadId: quiet, authorId: people.agent.id, teamId: teamA },
      { summary: 'Call logged', type: 'call', notes: 'Answered: wants 2BR', occurredAt: first, leadId: replied, authorId: people.agent.id, teamId: teamA },
    ])
    const now = dubai('2026-12-12T11:00:00')
    expect(await runner.runFollowUps(now)).toBe(1)
    const tasks = await db.select().from(schema.crmTasks)
    expect(tasks).toEqual([expect.objectContaining({ leadId: quiet, assigneeId: people.agent.id, title: expect.stringContaining('no reply 2 days') })])
    expect(await runner.runFollowUps(new Date(now.getTime() + 60_000))).toBe(0)
    // Outside working hours nothing happens.
    expect(await runner.runFollowUps(dubai('2026-12-12T22:00:00'))).toBe(0)
    // Stopping it on a lead is recorded and shows in the lead's details.
    as('agent')
    const stopped = await followUpActions.stopFollowUpsAction(replied, true)
    expect(stopped).toEqual({ ok: true, data: ['stopped'] })
    const detail = await crmData.loadLeadDetail(people.agent, quiet)
    expect(detail?.followUps).toEqual(['day-2'])
  })

  it('emails the client for an email step, from the agent, and logs it as automatic', async () => {
    process.env.SMTP_HOST = 'smtp.example.test'
    process.env.EMAIL_FROM = 'crm@svish.example'
    const first = dubai('2026-12-10T10:00:00')
    await db.insert(schema.workspaceSettings).values({
      key: 'follow_up_sequence',
      value: { on: true, since: '2026-12-01T00:00:00.000Z', steps: [{ id: 'day-2', day: 2, action: 'email', templateId: 'email-follow-up' }] },
    })
    const leadId = await addLead()
    await db.insert(schema.activities).values({
      summary: 'WhatsApp logged', type: 'whatsapp', notes: 'Sent options', occurredAt: first, leadId, authorId: people.agent.id, teamId: teamA,
    })
    expect(await runner.runFollowUps(dubai('2026-12-12T11:00:00'))).toBe(1)
    expect(mailed).toEqual([
      expect.objectContaining({ to: 'priya@example.com', fromName: 'Person agent', replyTo: 'agent@example.test', subject: 'Following up on your property search' }),
    ])
    const [email] = await db
      .select()
      .from(schema.activities)
      .where(and(eq(schema.activities.leadId, leadId), eq(schema.activities.type, 'email')))
    expect(email.authorId).toBeNull()
    const detail = await crmData.loadLeadDetail(people.agent, leadId)
    expect(detail?.activities.find((activity) => activity.type === 'email')?.author).toBe('Automatic')
    // Only admins change the steps.
    as('manager')
    expect((await followUpActions.saveFollowUpSequenceAction({ on: false, steps: [] })).ok).toBe(false)
    as('admin')
    const off = await followUpActions.saveFollowUpSequenceAction({ on: false, steps: [{ day: 3 }] })
    expect(off).toMatchObject({ ok: true, data: { on: false } })
  })

  it('recognises browsers and alerts on a new one; "This wasn’t me" signs it out and forgets it', async () => {
    const first = await alerts.recogniseDevice(people.manager.id, undefined, 'Mozilla/5.0 (Windows NT 10.0) Chrome/130')
    expect(first.isNew).toBe(false)
    const again = await alerts.recogniseDevice(people.manager.id, first.token, 'Mozilla/5.0 (Windows NT 10.0) Chrome/130')
    expect(again).toMatchObject({ token: first.token, isNew: false })
    const stranger = await alerts.recogniseDevice(people.manager.id, undefined, 'Mozilla/5.0 (Linux; Android 14) Chrome/130')
    expect(stranger.isNew).toBe(true)
    const mail = alerts.newSignInEmail({ name: 'Person manager', device: 'Chrome on Android', at: new Date(), ip: '10.0.0.9', link: 'https://crm.example/?open=security&session=x' })
    expect(mail.text).toContain('This wasn’t me')
    const mine = await sessions.recordSession(people.manager.id, 'cookie-1', 'Chrome on Windows', null, { isNew: false, deviceId: first.deviceId })
    const theirs = await sessions.recordSession(people.manager.id, 'cookie-2', 'Mozilla/5.0 (Linux; Android 14) Chrome/130', null, {
      isNew: true,
      deviceId: stranger.deviceId,
    })
    as('manager', mine)
    const listed = await sessionActions.listSessionsAction()
    expect(listed.ok && listed.data.find((device) => device.id === theirs)?.newDevice).toBe(true)
    const ended = await sessionActions.endSessionAction(theirs, true)
    expect(ended.ok && ended.data.map((device) => device.id)).toEqual([mine])
    const known = await db.select().from(schema.knownDevices).where(eq(schema.knownDevices.userId, people.manager.id))
    expect(known.map((device) => device.id)).toEqual([first.deviceId])
    const [entry] = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'auth.not_me'))
    expect(entry.summary).toContain('as not them')
  })

  it('shows System health to the admin only, without setting values', async () => {
    as('agent')
    expect(await health.systemHealthAction()).toEqual({ ok: false, error: 'Only administrators can see system health.' })
    as('admin')
    const report = await health.systemHealthAction()
    expect(report.ok).toBe(true)
    if (!report.ok) return
    const byId = new Map(report.data.checks.map((check) => [check.id, check]))
    expect(byId.get('database')?.state).toBe('ok')
    expect(byId.get('email')?.state).toBe('off')
    expect(byId.get('push')?.summary).toContain('5 devices')
    expect(JSON.stringify(report.data)).not.toContain('test-private')
  })
})
