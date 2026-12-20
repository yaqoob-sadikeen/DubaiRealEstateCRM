// Integration tests for push notifications: devices, preferences, instant
// notifications from actions, and the reminder/summary pass, against a real
// MySQL test database. The push service itself is replaced by a recorder.

import { randomUUID } from 'crypto'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DbUser } from '@/db/schema'

const TEST_URL = process.env.TEST_DATABASE_URL
const testDbName = TEST_URL ? decodeURIComponent(new URL(TEST_URL).pathname.slice(1)) : ''
const enabled = Boolean(TEST_URL && testDbName.endsWith('_test'))
if (TEST_URL && !enabled) {
  throw new Error(`Refusing to run: TEST_DATABASE_URL must name a database ending in "_test" (got "${testDbName}").`)
}
if (enabled) process.env.DATABASE_URL = TEST_URL
// Any non-empty keys: the recorder below replaces the real push service.
process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = 'test-public-key'
process.env.VAPID_PRIVATE_KEY = 'test-private-key'

const session = vi.hoisted(() => ({ user: null as DbUser | null }))
vi.mock('@/lib/app-auth', () => ({ getCurrentAppUser: async () => session.user, getSessionState: async () => null }))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '10.0.0.4' }),
  cookies: async () => ({ get: () => undefined }),
}))

type Db = typeof import('@/db')['db']
type Schema = typeof import('@/db/schema')
type Actions = typeof import('@/app/(frontend)/actions')
type PushActions = typeof import('@/app/(frontend)/push-actions')
type Push = typeof import('@/lib/push')
type Scheduler = typeof import('@/lib/push-scheduler')
type Inbound = typeof import('@/app/(frontend)/api/leads/inbound/route')

type Sent = { endpoint: string; title: string; body: string; url: string; ttl: number }

describe.skipIf(!enabled)('Push notifications with a real database', () => {
  let db: Db
  let schema: Schema
  let actions: Actions
  let pushActions: PushActions
  let push: Push
  let scheduler: Scheduler
  let inbound: Inbound
  const people = {} as Record<'admin' | 'managerA' | 'agentA1' | 'agentA2' | 'managerB', DbUser>
  const teams = { A: randomUUID(), B: randomUUID() }
  let sent: Sent[] = []
  /** Endpoints the "push service" says are gone (410). */
  const gone = new Set<string>()

  const as = async (who: keyof typeof people) => {
    // Re-read, as the real session does on every request (preferences change).
    people[who] = (await db.select().from(schema.users).where(eq(schema.users.id, people[who].id)))[0]
    session.user = people[who]
  }
  const endpointFor = (who: string, n = 1) => `https://fcm.googleapis.com/fcm/send/${who}-${n}`
  const subscribe = async (who: keyof typeof people, n = 1) => {
    await as(who)
    const result = await pushActions.savePushSubscriptionAction({
      endpoint: endpointFor(who, n),
      keys: { p256dh: 'BPx1y2z3_-abc', auth: 'aXzY12_-' },
      userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36',
    })
    if (!result.ok) throw new Error(result.error)
    return result.data
  }
  const to = (who: keyof typeof people) => sent.filter((item) => item.endpoint.includes(`/${who}-`))

  beforeAll(async () => {
    ;({ db } = await import('@/db'))
    schema = await import('@/db/schema')
    actions = await import('@/app/(frontend)/actions')
    pushActions = await import('@/app/(frontend)/push-actions')
    push = await import('@/lib/push')
    scheduler = await import('@/lib/push-scheduler')
    inbound = await import('@/app/(frontend)/api/leads/inbound/route')
    const { migrate } = await import('drizzle-orm/mysql2/migrator')
    await migrate(db, { migrationsFolder: 'drizzle' })
    push.setPushSenderForTests(async (target, body, options) => {
      if (gone.has(target.endpoint)) throw Object.assign(new Error('Gone'), { statusCode: 410 })
      const payload = JSON.parse(body)
      sent.push({ endpoint: target.endpoint, title: payload.title, body: payload.body, url: payload.url, ttl: options.TTL })
    })
  })

  afterAll(async () => {
    push.setPushSenderForTests(null)
    const pool = (db as unknown as { $client: { end: () => Promise<void> } }).$client
    await pool?.end?.()
  })

  beforeEach(async () => {
    sent = []
    gone.clear()
    await db.execute('SET FOREIGN_KEY_CHECKS = 0')
    for (const table of [
      'push_deliveries',
      'push_subscriptions',
      'audit_log',
      'integration_keys',
      'deals',
      'viewings',
      'properties',
      'activities',
      'crm_tasks',
      'booking_payments',
      'leads',
      'users',
      'teams',
    ]) {
      await db.execute(`TRUNCATE TABLE ${table}`)
    }
    await db.execute('SET FOREIGN_KEY_CHECKS = 1')
    await db.insert(schema.teams).values([
      { id: teams.A, name: 'Team A' },
      { id: teams.B, name: 'Team B' },
    ])
    const add = async (key: keyof typeof people, role: 'admin' | 'manager' | 'agent', team: string) => {
      const row = { id: randomUUID(), email: `${key}@example.test`, name: `Person ${key}`, role, teamId: team, active: true, languages: [] }
      await db.insert(schema.users).values(row)
      people[key] = (await db.select().from(schema.users).where(eq(schema.users.id, row.id)))[0]
    }
    await add('admin', 'admin', teams.A)
    await add('managerA', 'manager', teams.A)
    await add('agentA1', 'agent', teams.A)
    await add('agentA2', 'agent', teams.A)
    await add('managerB', 'manager', teams.B)
  })

  const newLead = async (who: keyof typeof people, agentId: string | null, extra: Record<string, unknown> = {}) => {
    await as(who)
    const result = await actions.saveLeadAction({
      id: `new-${randomUUID()}`,
      name: 'Priya Sharma',
      phone: `+971 50 ${Math.floor(1_000_000 + Math.random() * 8_999_999)}`,
      email: '',
      source: 'Bayut',
      stage: 'Qualified',
      budget: 2_500_000,
      currency: 'AED',
      purpose: 'Investment',
      financing: 'Unknown',
      agent: '',
      agentId,
      ...extra,
    } as never)
    if (!result.ok) throw new Error(result.error)
    return String(result.data.id)
  }

  describe('devices', () => {
    it('saves a device once, names it, and moves it when someone else signs in on it', async () => {
      const devices = await subscribe('agentA1')
      expect(devices).toEqual([expect.objectContaining({ device: 'Chrome on Android' })])
      await subscribe('agentA1') // same browser again
      expect(await db.select().from(schema.pushSubscriptions)).toHaveLength(1)
      // Another person signs in on the same browser: it is now theirs.
      await as('agentA2')
      await pushActions.savePushSubscriptionAction({
        endpoint: endpointFor('agentA1'),
        keys: { p256dh: 'BPx1y2z3_-abc', auth: 'aXzY12_-' },
      })
      const [row] = await db.select().from(schema.pushSubscriptions)
      expect(row.userId).toBe(people.agentA2.id)
    })

    it('refuses addresses that are not a push service', async () => {
      await as('agentA1')
      for (const endpoint of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://intranet.example/x']) {
        const result = await pushActions.savePushSubscriptionAction({ endpoint, keys: { p256dh: 'abc', auth: 'def' } })
        expect(result.ok).toBe(false)
      }
      const badKeys = await pushActions.savePushSubscriptionAction({
        endpoint: endpointFor('agentA1'),
        keys: { p256dh: 'not base64!', auth: 'x' },
      })
      expect(badKeys.ok).toBe(false)
      expect(await db.select().from(schema.pushSubscriptions)).toHaveLength(0)
    })

    it('lets people remove only their own devices', async () => {
      await subscribe('agentA1')
      const [row] = await db.select().from(schema.pushSubscriptions)
      await as('agentA2')
      await pushActions.removePushDeviceAction(row.id)
      await pushActions.deletePushSubscriptionAction(endpointFor('agentA1'))
      expect(await db.select().from(schema.pushSubscriptions)).toHaveLength(1)
      await as('agentA1')
      const result = await pushActions.deletePushSubscriptionAction(endpointFor('agentA1'))
      expect(result.ok && result.data).toEqual([])
    })

    it('forgets devices the push service says are gone, and skips inactive staff', async () => {
      await subscribe('agentA1', 1)
      await subscribe('agentA1', 2)
      gone.add(endpointFor('agentA1', 2))
      await as('agentA1')
      const test = await pushActions.sendTestPushAction()
      expect(test).toEqual({ ok: true, data: 1 })
      expect(await db.select().from(schema.pushSubscriptions)).toHaveLength(1)
      await db.update(schema.users).set({ active: false }).where(eq(schema.users.id, people.agentA1.id))
      expect(await push.sendPush([people.agentA1.id], { title: 'x', body: 'y', url: '/' }, { kind: 'assignments' })).toBe(0)
    })
  })

  describe('instant notifications', () => {
    it('tells an agent when a manager assigns them a lead, but not when they add their own', async () => {
      await subscribe('agentA1')
      await subscribe('managerA')
      const leadId = await newLead('managerA', people.agentA1.id)
      await vi.waitFor(() => expect(to('agentA1')).toHaveLength(1))
      expect(to('agentA1')[0]).toMatchObject({
        title: 'New lead assigned to you',
        body: 'Priya Sharma · Bayut · from Person managerA',
        url: `/?lead=${leadId}`,
      })
      await newLead('agentA1', null)
      await new Promise((resolve) => setTimeout(resolve, 200))
      expect(to('agentA1')).toHaveLength(1)
      expect(to('managerA')).toHaveLength(0)
    })

    it('respects "New leads and viewings for me" being turned off', async () => {
      await subscribe('agentA1')
      const saved = await pushActions.saveNotificationPrefsAction({ assignments: false })
      expect(saved).toEqual({ ok: true, data: { assignments: false, reminders: true, summary: true, messages: true, mentions: true } })
      await newLead('managerA', people.agentA1.id)
      await new Promise((resolve) => setTimeout(resolve, 300))
      expect(sent).toHaveLength(0)
    })

    it('tells the agent when someone else books a viewing for their lead', async () => {
      await subscribe('agentA1')
      const leadId = await newLead('managerA', people.agentA1.id)
      await vi.waitFor(() => expect(to('agentA1')).toHaveLength(1))
      await as('managerA')
      const when = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
      const result = await actions.scheduleViewingAction({ leadId, location: 'Marina Vista 1204', scheduledAt: when.toISOString() })
      expect(result.ok).toBe(true)
      await vi.waitFor(() => expect(to('agentA1')).toHaveLength(2))
      expect(to('agentA1')[1].title).toBe('Viewing booked for you')
      expect(to('agentA1')[1].body).toContain('Marina Vista 1204')
      expect(to('agentA1')[1].body).toContain('(by Person managerA)')
    })

    it('gives a portal lead to the team’s manager when routing is off', async () => {
      await subscribe('managerA')
      await subscribe('managerB')
      await as('admin')
      const key = await actions.createIntegrationKeyAction({ name: 'Bayut feed', source: 'Bayut', teamId: teams.A })
      if (!key.ok) throw new Error(key.error)
      const response = await inbound.POST(
        new Request('http://localhost/api/leads/inbound', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key.data.key}` },
          body: JSON.stringify({ name: 'Omar Haddad', phone: '+971 55 765 4321' }),
        }),
      )
      expect(response.status).toBe(201)
      await vi.waitFor(() => expect(to('managerA')).toHaveLength(1))
      expect(to('managerA')[0]).toMatchObject({ title: 'New lead assigned to you', body: 'Omar Haddad · Bayut' })
      expect(to('managerB')).toHaveLength(0)
      const [row] = await db.select().from(schema.leads).where(eq(schema.leads.name, 'Omar Haddad'))
      expect(row.assignedAgentId).toBe(people.managerA.id)
    })
  })

  describe('reminders and the morning summary', () => {
    const NOW = new Date('2026-12-14T08:00:00Z') // 12:00 Dubai, after the morning summary window
    const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000)
    const task = async (who: 'agentA1' | 'agentA2', title: string, dueAt: Date, leadId: string | null = null) => {
      await as(who)
      const result = await actions.saveTaskAction(leadId, title, dueAt.toISOString())
      if (!result.ok) throw new Error(result.error)
      return String(result.data)
    }

    it('reminds once, 15 minutes before a task, and skips ones far off or long overdue', async () => {
      await subscribe('agentA1')
      await task('agentA1', 'Call back Priya', minutes(10))
      await task('agentA1', 'Send brochure', minutes(40))
      await task('agentA1', 'Old task', minutes(-30))
      expect(await scheduler.runReminderPass(NOW)).toBe(1)
      expect(sent[0]).toMatchObject({ title: 'Task due at 12:10 PM', body: 'Call back Priya', url: '/?page=tasks', ttl: 3600 })
      expect(await scheduler.runReminderPass(minutes(1))).toBe(0) // not twice
      expect(await scheduler.runReminderPass(minutes(26))).toBe(1) // the 10:40 task, now 14 minutes away
    })

    it('reminds again after a task is moved, and not for completed tasks', async () => {
      await subscribe('agentA1')
      const id = await task('agentA1', 'Call back Priya', minutes(10))
      await scheduler.runReminderPass(NOW)
      await actions.updateTaskAction(id, null, 'Call back Priya', minutes(70).toISOString(), false)
      expect(await scheduler.runReminderPass(minutes(60))).toBe(1)
      const done = await task('agentA1', 'Done already', minutes(5))
      await actions.setTaskStatusAction(done, true)
      expect(await scheduler.runReminderPass(minutes(1))).toBe(0)
    })

    it('reminds an hour before a viewing and before follow-ups on existing leads', async () => {
      await subscribe('agentA1')
      const leadId = await newLead('agentA1', null)
      // The lead was created earlier; its follow-up is in 12 minutes.
      await db
        .update(schema.leads)
        .set({ createdAt: minutes(-120), nextFollowUp: minutes(12) })
        .where(eq(schema.leads.id, leadId))
      await db.insert(schema.viewings).values({
        leadId,
        location: 'Marina Vista 1204',
        scheduledAt: minutes(55),
        agentId: people.agentA1.id,
        teamId: teams.A,
      })
      expect(await scheduler.runReminderPass(NOW)).toBe(2)
      expect(sent.map((item) => item.title).sort()).toEqual(['Follow-up at 12:12 PM', 'Viewing at 12:55 PM'])
      expect(sent.find((item) => item.title.startsWith('Viewing'))?.body).toBe('Priya Sharma · Marina Vista 1204')
    })

    it('does not remind other people, or people who turned reminders off', async () => {
      await subscribe('agentA1')
      await subscribe('agentA2')
      await task('agentA2', 'Their task', minutes(5))
      await as('agentA2')
      await pushActions.saveNotificationPrefsAction({ reminders: false })
      expect(await scheduler.runReminderPass(NOW)).toBe(0)
    })

    it('sends one morning summary at 08:30 Dubai time with today’s work', async () => {
      const morning = new Date('2026-12-14T04:35:00Z') // 08:35 Dubai
      await subscribe('agentA1')
      await subscribe('managerA')
      await subscribe('agentA2') // nothing to do: no summary
      await task('agentA1', 'Today', new Date('2026-12-14T08:00:00Z'))
      await task('agentA1', 'Overdue', new Date('2026-12-13T08:00:00Z'))
      await db.insert(schema.leads).values({
        name: 'Manager’s client',
        phone: '+971 50 111 2233',
        source: 'Bayut',
        teamId: teams.A,
        assignedAgentId: people.managerA.id,
        nextFollowUp: new Date('2026-12-13T08:00:00Z'),
      })
      expect(await scheduler.runReminderPass(new Date('2026-12-14T04:20:00Z'))).toBe(0) // 08:20: too early
      expect(await scheduler.runReminderPass(morning)).toBe(2)
      expect(to('agentA1')[0]).toMatchObject({ title: 'Good morning, Person', body: 'Today: 1 task. Overdue: 1 task.' })
      expect(to('managerA')[0].body).toBe('Overdue: 1 follow-up.')
      expect(to('agentA2')).toHaveLength(0)
      expect(await scheduler.runReminderPass(new Date('2026-12-14T05:00:00Z'))).toBe(0) // once a day
    })
  })
})
