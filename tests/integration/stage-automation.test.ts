// Integration tests for the automatic stage changes (src/lib/stage-rules.ts and
// src/lib/stage-automation.ts) against the real MySQL test database.

import { createHmac, randomUUID } from 'crypto'
import { and, asc, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DbUser } from '@/db/schema'

const TEST_URL = process.env.TEST_DATABASE_URL
const testDbName = TEST_URL ? decodeURIComponent(new URL(TEST_URL).pathname.slice(1)) : ''
const enabled = Boolean(TEST_URL && testDbName.endsWith('_test'))
if (enabled) process.env.DATABASE_URL = TEST_URL

const session = vi.hoisted(() => ({ user: null as DbUser | null }))
vi.mock('@/lib/app-auth', () => ({ getCurrentAppUser: async () => session.user }))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '10.0.0.1' }),
  cookies: async () => ({ get: () => undefined }),
}))

type Db = typeof import('@/db')['db']
type Schema = typeof import('@/db/schema')

const WA_ENV = {
  WHATSAPP_TOKEN: 'test-token',
  WHATSAPP_PHONE_NUMBER_ID: 'PN1',
  WHATSAPP_APP_SECRET: 'test-app-secret',
  WHATSAPP_VERIFY_TOKEN: 'test-verify-token',
}

describe.skipIf(!enabled)('automatic stage changes with a real database', () => {
  let db: Db
  let schema: Schema
  let actions: typeof import('@/app/(frontend)/actions')
  let stageActions: typeof import('@/app/(frontend)/stage-actions')
  let data: typeof import('@/lib/crm-data')
  let webhook: typeof import('@/app/(frontend)/api/whatsapp/webhook/route')
  const people = {} as Record<'admin' | 'manager' | 'agent', DbUser>
  const teamId = randomUUID()
  const as = (who: keyof typeof people) => {
    session.user = people[who]
  }

  beforeAll(async () => {
    ;({ db } = await import('@/db'))
    schema = await import('@/db/schema')
    actions = await import('@/app/(frontend)/actions')
    stageActions = await import('@/app/(frontend)/stage-actions')
    data = await import('@/lib/crm-data')
    webhook = await import('@/app/(frontend)/api/whatsapp/webhook/route')
    const { migrate } = await import('drizzle-orm/mysql2/migrator')
    await migrate(db, { migrationsFolder: 'drizzle' })
  })

  afterAll(async () => {
    const pool = (db as unknown as { $client: { end: () => Promise<void> } }).$client
    await pool?.end?.()
  })

  beforeEach(async () => {
    await db.execute('SET FOREIGN_KEY_CHECKS = 0')
    for (const table of [
      'workspace_settings',
      'whatsapp_messages',
      'viewings',
      'audit_log',
      'activities',
      'leads',
      'users',
      'teams',
    ]) {
      await db.execute(`TRUNCATE TABLE ${table}`)
    }
    await db.execute('SET FOREIGN_KEY_CHECKS = 1')
    await db.insert(schema.teams).values({ id: teamId, name: 'Team' })
    for (const [key, role] of [
      ['admin', 'admin'],
      ['manager', 'manager'],
      ['agent', 'agent'],
    ] as const) {
      const id = randomUUID()
      await db.insert(schema.users).values({ id, email: `${key}@example.test`, name: `Person ${key}`, role, teamId, active: true, languages: [] })
      people[key] = (await db.select().from(schema.users).where(eq(schema.users.id, id)))[0]
    }
  })

  afterEach(() => {
    for (const key of Object.keys(WA_ENV)) delete process.env[key]
  })

  const addLead = async (over: Partial<Schema['leads']['$inferInsert']> = {}) => {
    const id = randomUUID()
    await db.insert(schema.leads).values({
      id,
      name: 'Priya Sharma',
      phone: '050 123 4567',
      phoneKey: '501234567',
      source: 'Bayut',
      assignedAgentId: people.agent.id,
      teamId,
      ...over,
    })
    return id
  }
  const leadRow = async (id: string) => (await db.select().from(schema.leads).where(eq(schema.leads.id, id)))[0]
  const stageNotes = async (id: string) =>
    (
      await db
        .select()
        .from(schema.activities)
        .where(and(eq(schema.activities.leadId, id), eq(schema.activities.summary, 'Stage changed automatically')))
        .orderBy(asc(schema.activities.occurredAt))
    ).map((row) => row.notes)
  const log = async (id: string, type: string, notes: string) => {
    const result = await actions.saveActivityAction(id, type, notes)
    if (!result.ok) throw new Error(result.error)
    return result.data
  }

  it('moves a lead forward as calls are logged, and notes each move on the timeline', async () => {
    const id = await addLead()
    as('agent')

    // Unanswered calls move nothing but are counted.
    const missed = await log(id, 'call', 'No answer')
    expect(missed.automation).toEqual({ missedCalls: 1 })
    await log(id, 'call', 'Call back later — driving')
    expect(await leadRow(id)).toMatchObject({ stage: 'new', missedCalls: 2 })

    // A WhatsApp sent: Contacted, but not a conversation.
    const message = await log(id, 'whatsapp', 'Sent the brochure')
    expect(message.automation).toMatchObject({ stage: 'Contacted', note: { author: 'Automatic', type: 'note' } })
    expect(await leadRow(id)).toMatchObject({ stage: 'contacted', missedCalls: 2 })

    // Answered, but no budget or area yet: stays Contacted, unanswered count resets.
    const answered = await log(id, 'call', 'Answered — looking in JVC')
    expect(answered.automation).toEqual({ missedCalls: 0, repliedAt: expect.any(String) })
    expect((await leadRow(id)).stage).toBe('contacted')

    // The agent fills in the budget and area: the earlier conversation qualifies the lead.
    const [screenLead] = await data.scopedLeads(people.agent, eq(schema.leads.id, id))
    const saved = await actions.saveLeadAction({ ...screenLead, budget: 1_800_000, area: 'JVC' })
    if (!saved.ok) throw new Error(saved.error)
    expect(saved.data.stage).toBe('Qualified')
    expect(await stageNotes(id)).toEqual([
      'Moved to Contacted automatically: WhatsApp logged.',
      'Moved to Qualified automatically: budget and area added.',
    ])

    // Notes on the timeline say who: "Automatic".
    as('agent')
    const detail = await actions.loadLeadDetailAction(id)
    if (!detail.ok) throw new Error(detail.error)
    expect(detail.data.activities.filter((item) => item.author === 'Automatic')).toHaveLength(2)

    // Every move is in the audit log, by the person whose action caused it.
    const audits = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, id))
    const moves = audits.filter((row) => row.summary.includes('automatically')).map((row) => [row.actorId, row.changes])
    expect(moves).toHaveLength(2)
    expect(moves).toEqual(
      expect.arrayContaining([
        [people.agent.id, { stage: ['new', 'contacted'] }],
        [people.agent.id, { stage: ['contacted', 'qualified'] }],
      ]),
    )
  })

  it('goes to Viewing when one is booked and to Negotiation on an offer, never into Won or back', async () => {
    const id = await addLead({ stage: 'contacted' })
    as('agent')
    const booked = await actions.scheduleViewingAction({
      leadId: id,
      location: 'Marina Gate',
      scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
    })
    if (!booked.ok) throw new Error(booked.error)
    expect(booked.data.lead?.stage).toBe('Viewing')
    expect((await stageNotes(id))[0]).toMatch(/^Moved to Viewing automatically: viewing booked for \d{1,2} [A-Z][a-z]{2}\.$/)

    const done = await actions.updateViewingAction(booked.data.viewing.id, { status: 'completed', outcome: 'Loved it', offer: true })
    if (!done.ok) throw new Error(done.error)
    expect(done.data.automation).toMatchObject({ stage: 'Negotiation' })
    expect(await leadRow(id)).toMatchObject({ stage: 'negotiation' })
    const viewingNote = await db
      .select()
      .from(schema.activities)
      .where(and(eq(schema.activities.leadId, id), eq(schema.activities.summary, 'Viewing completed')))
    expect(viewingNote[0].notes).toContain('Making an offer')

    // Moved back by hand: nothing moves it again until something new happens.
    await db.update(schema.leads).set({ stage: 'qualified' }).where(eq(schema.leads.id, id))
    await log(id, 'note', 'Client travelling until January')
    expect((await leadRow(id)).stage).toBe('qualified')
    // An earlier stage never pulls it back.
    await log(id, 'call', 'Answered — still keen')
    expect((await leadRow(id)).stage).toBe('qualified')

    // Won and Lost are never changed automatically.
    for (const stage of ['won', 'lost'] as const) {
      await db.update(schema.leads).set({ stage }).where(eq(schema.leads.id, id))
      const offer = await log(id, 'call', 'Making an offer — AED 2.1M')
      expect(offer.automation?.stage).toBeUndefined()
      expect((await leadRow(id)).stage).toBe(stage)
    }
  })

  it('lets only the admin turn rules off, and then leaves leads alone', async () => {
    as('manager')
    expect(await stageActions.saveStageRulesAction({ contacted: false, qualified: true, viewing: true, negotiation: true, cold: true })).toMatchObject({
      ok: false,
    })
    as('admin')
    const saved = await stageActions.saveStageRulesAction({ contacted: false, qualified: true, viewing: false, negotiation: true, cold: false })
    expect(saved).toMatchObject({ ok: true, data: { contacted: false, viewing: false, cold: false } })
    const audit = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'settings.stage_rules'))
    expect(audit[0].changes).toEqual({
      'New → Contacted': ['on', 'off'],
      '→ Viewing': ['on', 'off'],
      'Going-cold reminders': ['on', 'off'],
    })
    // Everyone gets the rules with their CRM data.
    expect((await data.loadCRMData(people.agent)).stageRules).toMatchObject({ contacted: false, cold: false })

    const id = await addLead()
    as('agent')
    await log(id, 'whatsapp', 'Sent the brochure')
    expect((await leadRow(id)).stage).toBe('new')
    const booked = await actions.scheduleViewingAction({ leadId: id, location: 'Office', scheduledAt: new Date(Date.now() + 86_400_000).toISOString() })
    expect(booked.ok && booked.data.lead?.stage).toBe('New')
    expect(await stageNotes(id)).toEqual([])
  })

  it('moves a lead on when the client replies on WhatsApp', async () => {
    const id = await addLead({ budget: 1_500_000, bedrooms: '1 BR', missedCalls: 4 })
    Object.assign(process.env, WA_ENV)
    const raw = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'WABA',
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: 'PN1' },
                messages: [{ from: '971501234567', id: 'wamid.r1', type: 'text', text: { body: 'Still looking!' } }],
              },
            },
          ],
        },
      ],
    })
    const response = await webhook.POST(
      new Request('http://crm.test/api/whatsapp/webhook', {
        method: 'POST',
        body: raw,
        headers: { 'x-hub-signature-256': `sha256=${createHmac('sha256', WA_ENV.WHATSAPP_APP_SECRET).update(raw).digest('hex')}` },
      }),
    )
    expect(response.status).toBe(200)
    // A reply is a conversation, and the budget and bedrooms are known: Qualified.
    expect(await leadRow(id)).toMatchObject({ stage: 'qualified', missedCalls: 0 })
    expect(await stageNotes(id)).toEqual(['Moved to Qualified automatically: client replied on WhatsApp.'])
    const [audit] = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, id))
    expect(audit).toMatchObject({ actorId: null, actorName: 'Automatic' })
  })

  it('leaves the stage alone when the person saving the lead changes it themselves', async () => {
    const id = await addLead({ stage: 'contacted' })
    as('agent')
    await log(id, 'meeting', 'Met at the office')
    const [screenLead] = await data.scopedLeads(people.agent, eq(schema.leads.id, id))
    const saved = await actions.saveLeadAction({ ...screenLead, stage: 'New', budget: 900_000, area: 'JLT' })
    if (!saved.ok) throw new Error(saved.error)
    expect(saved.data.stage).toBe('New')
  })
})
