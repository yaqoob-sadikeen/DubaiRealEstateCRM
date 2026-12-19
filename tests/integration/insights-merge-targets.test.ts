// Integration tests for merging duplicate leads, monthly targets, the stage
// history (from the audit log) and the last-reply time used by the hot lead
// score, against the real MySQL test database.

import { randomUUID } from 'crypto'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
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

describe.skipIf(!enabled)('merging, targets and stage history with a real database', () => {
  let db: Db
  let schema: Schema
  let actions: typeof import('@/app/(frontend)/actions')
  let merge: typeof import('@/app/(frontend)/merge-actions')
  let targets: typeof import('@/app/(frontend)/target-actions')
  let data: typeof import('@/lib/crm-data')
  let monthKey: typeof import('@/lib/targets')['monthKey']
  const people = {} as Record<'admin' | 'manager' | 'agent' | 'otherManager' | 'otherAgent', DbUser>
  const teamA = randomUUID()
  const teamB = randomUUID()
  const as = (who: keyof typeof people) => {
    session.user = people[who]
  }

  beforeAll(async () => {
    ;({ db } = await import('@/db'))
    schema = await import('@/db/schema')
    actions = await import('@/app/(frontend)/actions')
    merge = await import('@/app/(frontend)/merge-actions')
    targets = await import('@/app/(frontend)/target-actions')
    data = await import('@/lib/crm-data')
    ;({ monthKey } = await import('@/lib/targets'))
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
      'sales_targets',
      'kyc_records',
      'booking_payments',
      'deals',
      'lead_properties',
      'protected_documents',
      'crm_tasks',
      'viewings',
      'whatsapp_messages',
      'audit_log',
      'activities',
      'leads',
      'users',
      'teams',
    ]) {
      await db.execute(`TRUNCATE TABLE ${table}`)
    }
    await db.execute('SET FOREIGN_KEY_CHECKS = 1')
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
      source: 'Bayut',
      assignedAgentId: people.agent.id,
      teamId: teamA,
      ...over,
    })
    return id
  }
  const leadRow = async (id: string) => (await db.select().from(schema.leads).where(eq(schema.leads.id, id)))[0]

  it('merges a duplicate: everything moves, details are filled, the duplicate is archived', async () => {
    const keep = await addLead({ stage: 'contacted', email: null, area: null, missedCalls: 2 })
    const dup = await addLead({ name: 'Priya S.', source: 'Property Finder', stage: 'viewing', email: 'priya@example.com', area: 'JVC', budget: 1_500_000, goldenVisa: true, missedCalls: 0 })
    const at = new Date()
    await db.insert(schema.activities).values({ summary: 'Call logged', type: 'call', notes: 'Answered', occurredAt: at, leadId: dup, authorId: people.agent.id, teamId: teamA })
    await db.insert(schema.crmTasks).values({ id: randomUUID(), title: 'Send brochure', leadId: dup, assigneeId: people.agent.id, teamId: teamA, dueAt: at, status: 'open' })
    await db.insert(schema.viewings).values({ id: randomUUID(), leadId: dup, location: 'Marina Gate', scheduledAt: at, agentId: people.agent.id, teamId: teamA })
    await db.insert(schema.leadProperties).values({ id: randomUUID(), leadId: dup, name: 'JVC 1BR' })
    await db.insert(schema.whatsappMessages).values({ leadId: dup, teamId: teamA, direction: 'in', phone: '971501234567', body: 'Hi', status: 'received' })

    // Agents may not merge; leads outside your scope are not available.
    as('agent')
    expect(await merge.mergeLeadsAction(keep, dup)).toMatchObject({ ok: false, error: expect.stringContaining('managers') })
    as('otherManager')
    expect(await merge.mergeLeadsAction(keep, dup)).toMatchObject({ ok: false })

    as('manager')
    const result = await merge.mergeLeadsAction(keep, dup)
    if (!result.ok) throw new Error(result.error)
    expect(result.data.lead).toMatchObject({ id: keep, stage: 'Viewing', email: 'priya@example.com', area: 'JVC', budget: 1_500_000, goldenVisa: true })
    for (const table of [schema.crmTasks, schema.viewings, schema.leadProperties, schema.whatsappMessages] as const) {
      const rows = await db.select({ leadId: table.leadId }).from(table)
      expect(rows.every((row) => row.leadId === keep)).toBe(true)
    }
    const timeline = await db.select().from(schema.activities).where(eq(schema.activities.leadId, keep))
    expect(timeline.map((row) => row.summary).sort()).toEqual(['Call logged', 'Merged duplicate lead'])
    expect(await leadRow(keep)).toMatchObject({ missedCalls: 0 })
    expect((await leadRow(dup)).archivedAt).not.toBeNull()
    // Audited, and the stage change is in the history.
    const audit = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'lead.merge'))
    expect(audit[0].summary).toBe('Merged duplicate Priya S. into Priya Sharma')
    const history = await data.loadStageHistory(people.manager)
    expect(history).toEqual([expect.objectContaining({ leadId: keep, from: 'Contacted', to: 'Viewing' })])
    // The archived duplicate is gone from the lists.
    expect((await data.scopedLeads(people.manager)).map((l) => l.id)).toEqual([keep])
  })

  it('makes the kept lead Won when the duplicate had a live deal', async () => {
    const keep = await addLead({ stage: 'negotiation' })
    const dup = await addLead({ name: 'Dup', stage: 'won' })
    await db.insert(schema.deals).values({
      id: randomUUID(),
      leadId: dup,
      title: 'Marina 2BR',
      dealType: 'secondary',
      stage: 'reserved',
      priceAED: 2_000_000,
      commissionPct: 2,
      commissionAED: 40_000,
      agentId: people.agent.id,
      teamId: teamA,
    })
    as('admin')
    const result = await merge.mergeLeadsAction(keep, dup)
    expect(result.ok && result.data.lead.stage).toBe('Won')
    const [deal] = await db.select().from(schema.deals)
    expect(deal.leadId).toBe(keep)
  })

  it('lets managers set targets for their own agents and the admin for anyone', async () => {
    const month = monthKey()
    const row = (who: keyof typeof people, over = {}) => ({ userId: people[who].id, deals: 2, viewings: 8, commission: '120,000', ...over })
    as('agent')
    expect(await targets.saveTargetsAction(month, [row('agent')])).toMatchObject({ ok: false })
    as('manager')
    expect(await targets.saveTargetsAction(month, [row('otherAgent')])).toMatchObject({ ok: false, error: expect.stringContaining('your team') })
    expect(await targets.saveTargetsAction(month, [row('manager')])).toMatchObject({ ok: false, error: expect.stringContaining('admin') })
    expect(await targets.saveTargetsAction('2020-01', [row('agent')])).toMatchObject({ ok: false })
    expect(await targets.saveTargetsAction(month, [row('agent', { deals: -1 })])).toMatchObject({ ok: false })
    const saved = await targets.saveTargetsAction(month, [row('agent')])
    expect(saved).toMatchObject({ ok: true, data: [{ userId: people.agent.id, month, deals: 2, viewings: 8, commission: 120_000 }] })
    // Saving again updates the same row.
    await targets.saveTargetsAction(month, [row('agent', { deals: 3 })])
    as('admin')
    await targets.saveTargetsAction(month, [row('manager'), row('otherAgent')])
    expect(await db.select().from(schema.salesTargets)).toHaveLength(3)

    // Each person gets the targets of the people they can see.
    const seen = async (who: keyof typeof people) =>
      (await data.loadTargets(people[who])).map((t) => [t.userId, t.deals]).sort()
    expect(await seen('agent')).toEqual([[people.agent.id, 3]])
    expect(await seen('manager')).toEqual([[people.agent.id, 3], [people.manager.id, 2]].sort())
    expect((await seen('admin')).length).toBe(3)
    const audit = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'targets.save'))
    expect(audit).toHaveLength(3)
  })

  it('knows when the client last took part, for the hot lead score', async () => {
    const id = await addLead()
    const base = Date.now() - 5 * 24 * 60 * 60 * 1000
    const log = (summary: string, type: 'call' | 'whatsapp' | 'meeting' | 'viewing' | 'note', notes: string, days: number) =>
      db.insert(schema.activities).values({ summary, type, notes, occurredAt: new Date(base + days * 86_400_000), leadId: id, authorId: null, teamId: teamA })
    await log('Call logged', 'call', 'Answered — keen', 0)
    await log('Call logged', 'call', 'No answer', 1)
    await log('WhatsApp to Priya Sharma', 'whatsapp', 'Sent from the CRM: hi', 2)
    await log('Viewing no-show', 'viewing', 'Client did not attend', 3)
    const [first] = await data.scopedLeads(people.admin, eq(schema.leads.id, id))
    expect(first.lastReplyISO).toBe(new Date(base).toISOString())
    await log('WhatsApp from Priya Sharma', 'whatsapp', 'Reply: yes', 4)
    const [second] = await data.scopedLeads(people.admin, eq(schema.leads.id, id))
    expect(second.lastReplyISO).toBe(new Date(base + 4 * 86_400_000).toISOString())
  })

  it('records every stage change for the stage-time report, only for leads in scope', async () => {
    const mine = await addLead()
    const theirs = await addLead({ teamId: teamB, assignedAgentId: people.otherAgent.id, phone: '055 000 0000', phoneKey: '550000000' })
    as('agent')
    const [screenLead] = await data.scopedLeads(people.agent, eq(schema.leads.id, mine))
    await actions.saveLeadAction({ ...screenLead, stage: 'Qualified' })
    await actions.saveActivityAction(mine, 'note', 'just a note')
    as('otherAgent')
    const [other] = await data.scopedLeads(people.otherAgent, eq(schema.leads.id, theirs))
    await actions.saveLeadAction({ ...other, stage: 'Contacted' })
    const history = await data.loadStageHistory(people.agent)
    expect(history).toEqual([expect.objectContaining({ leadId: mine, from: 'New', to: 'Qualified' })])
    expect(await data.loadStageHistory(people.admin)).toHaveLength(2)
  })
})
