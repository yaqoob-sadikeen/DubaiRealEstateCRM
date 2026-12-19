// Integration tests against the real MySQL test database: agent payouts,
// bulk archiving, older closed leads (paged from the server) and private
// calendar links.

import { randomUUID } from 'crypto'
import { eq, inArray, sql } from 'drizzle-orm'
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

describe.skipIf(!enabled)('payouts, archiving, older leads and calendar links with a real database', () => {
  let db: Db
  let schema: Schema
  let dealActions: typeof import('@/app/(frontend)/deal-actions')
  let archive: typeof import('@/app/(frontend)/archive-actions')
  let leadList: typeof import('@/app/(frontend)/lead-list-actions')
  let calendar: typeof import('@/app/(frontend)/calendar-actions')
  let links: typeof import('@/lib/calendar-links')
  let data: typeof import('@/lib/crm-data')
  const people = {} as Record<'admin' | 'manager' | 'agent' | 'otherManager' | 'otherAgent', DbUser>
  const teamA = randomUUID()
  const teamB = randomUUID()
  const as = (who: keyof typeof people) => {
    session.user = people[who]
  }

  beforeAll(async () => {
    ;({ db } = await import('@/db'))
    schema = await import('@/db/schema')
    dealActions = await import('@/app/(frontend)/deal-actions')
    archive = await import('@/app/(frontend)/archive-actions')
    leadList = await import('@/app/(frontend)/lead-list-actions')
    calendar = await import('@/app/(frontend)/calendar-actions')
    links = await import('@/lib/calendar-links')
    data = await import('@/lib/crm-data')
    const { migrate } = await import('drizzle-orm/mysql2/migrator')
    await migrate(db, { migrationsFolder: 'drizzle' })
  })

  const clear = async () => {
    await db.execute('SET FOREIGN_KEY_CHECKS = 0')
    for (const table of [
      'commission_payouts',
      'calendar_feeds',
      'kyc_records',
      'booking_payments',
      'deals',
      'crm_tasks',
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
  }

  afterAll(async () => {
    await clear()
    const pool = (db as unknown as { $client: { end: () => Promise<void> } }).$client
    await pool?.end?.()
  })

  beforeEach(async () => {
    await clear()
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
  /** A won or lost lead last changed `days` ago. */
  const closedLead = async (name: string, stage: 'won' | 'lost', days: number, over: Partial<Schema['leads']['$inferInsert']> = {}) => {
    const id = await addLead({ name, stage, ...over })
    const when = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
    await db.update(schema.leads).set({ createdAt: when }).where(eq(schema.leads.id, id))
    // Set last, explicitly, so ON UPDATE doesn't move it to now.
    await db.execute(sql`UPDATE leads SET updated_at = ${when} WHERE id = ${id}`)
    return id
  }
  const addDeal = async (over: Partial<Schema['deals']['$inferInsert']> = {}) => {
    const id = randomUUID()
    await db.insert(schema.deals).values({
      id,
      leadId: await addLead({ stage: 'won' }),
      title: 'Marina Vista 1204',
      stage: 'completed',
      priceAED: 2_000_000,
      commissionPct: 2,
      commissionAED: 40_000,
      agentSharePct: 50,
      commissionReceivedAED: 40_000,
      agentId: people.agent.id,
      teamId: teamA,
      ...over,
    })
    return id
  }

  it('records agent payouts within the agent’s share, for managers of the team only', async () => {
    const dealId = await addDeal()
    as('agent')
    expect(await dealActions.recordPayoutAction(dealId, { amountAED: 1000 })).toMatchObject({ ok: false, error: expect.stringContaining('managers') })
    as('otherManager')
    expect(await dealActions.recordPayoutAction(dealId, { amountAED: 1000 })).toMatchObject({ ok: false, error: 'This deal could not be found.' })

    as('manager')
    const first = await dealActions.recordPayoutAction(dealId, { amountAED: 12_000, paidAt: '2026-12-01T08:00:00Z', reference: 'TRF-1' })
    if (!first.ok) throw new Error(first.error)
    expect(first.data.payouts).toMatchObject([{ amountAED: 12_000, reference: 'TRF-1', recordedBy: 'Person manager' }])
    // The share is 20,000: only 8,000 more may be paid.
    expect(await dealActions.recordPayoutAction(dealId, { amountAED: 9_000 })).toMatchObject({ ok: false, error: expect.stringContaining('8,000') })
    expect(await dealActions.recordPayoutAction(dealId, { amountAED: 100, paidAt: new Date(Date.now() + 86_400_000).toISOString() })).toMatchObject({
      ok: false,
      error: expect.stringContaining('future'),
    })
    const second = await dealActions.recordPayoutAction(dealId, { amountAED: 8_000 })
    if (!second.ok) throw new Error(second.error)
    expect(second.data.payouts).toHaveLength(2)
    expect(await dealActions.recordPayoutAction(dealId, { amountAED: 1 })).toMatchObject({ ok: false, error: expect.stringContaining('already been paid') })

    // A deal with payouts is kept; removing a payout is audited.
    expect(await dealActions.deleteDealAction(dealId)).toMatchObject({ ok: false, error: expect.stringContaining('Cancel the deal') })
    const removed = await dealActions.deletePayoutAction(dealId, second.data.payouts[1].id)
    if (!removed.ok) throw new Error(removed.error)
    expect(removed.data.payouts).toHaveLength(1)
    const audits = await db.select().from(schema.auditLog).where(inArray(schema.auditLog.action, ['deal.payout', 'deal.payout_delete']))
    expect(audits).toHaveLength(3)

    // The agent sees their own payouts with the deal.
    const [seen] = await data.loadDeals(people.agent)
    expect(seen.payouts.map((p) => p.amountAED)).toEqual([12_000])
    expect(await data.loadDeals(people.otherAgent)).toHaveLength(0)
  })

  it('refuses payouts on a cancelled deal', async () => {
    const dealId = await addDeal({ stage: 'cancelled', cancelReason: 'Buyer withdrew' })
    as('admin')
    expect(await dealActions.recordPayoutAction(dealId, { amountAED: 100 })).toMatchObject({ ok: false, error: expect.stringContaining('cancelled') })
  })

  it('archives several leads at once, only within the manager’s team', async () => {
    const mine = await addLead({ name: 'Mine 1' })
    const mine2 = await addLead({ name: 'Mine 2' })
    const theirs = await addLead({ name: 'Theirs', teamId: teamB, assignedAgentId: people.otherAgent.id })
    as('agent')
    expect(await archive.archiveLeadsAction([mine])).toMatchObject({ ok: false })
    as('manager')
    const result = await archive.archiveLeadsAction([mine, mine2, theirs, 'not-a-uuid'])
    if (!result.ok) throw new Error(result.error)
    expect(result.data.sort()).toEqual([mine, mine2].sort())
    const rows = await db.select({ id: schema.leads.id, archivedAt: schema.leads.archivedAt }).from(schema.leads)
    expect(rows.filter((row) => row.archivedAt).map((row) => row.id).sort()).toEqual([mine, mine2].sort())
    expect(await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'lead.archive'))).toHaveLength(2)
    const listed = await archive.listArchivedLeadsAction()
    expect(listed.ok && listed.data.map((row) => row.name).sort()).toEqual(['Mine 1', 'Mine 2'])
  })

  it('keeps older closed leads on the server and pages through them', async () => {
    const open = await addLead({ name: 'Open lead', stage: 'contacted' })
    const recentWin = await closedLead('Recent win', 'won', 30)
    const oldWin = await closedLead('Old win', 'won', 200)
    const oldLoss = await closedLead('Old loss', 'lost', 300, { phone: '+971 55 765 4321', phoneKey: '557654321' })
    await closedLead('Other team old win', 'won', 200, { teamId: teamB, assignedAgentId: people.otherAgent.id })
    // An old lead that is still open stays loaded.
    const oldOpen = await closedLead('Old open', 'won', 200)
    await db.execute(sql`UPDATE leads SET stage = 'negotiation', updated_at = ${new Date(Date.now() - 200 * 86_400_000)} WHERE id = ${oldOpen}`)

    const loaded = await data.loadCRMData(people.manager)
    expect(loaded.leads.map((lead) => lead.id).sort()).toEqual([open, recentWin, oldOpen].sort())
    expect(loaded.olderClosedLeads).toBe(2)

    as('manager')
    const page1 = await leadList.olderLeadsAction({ page: 1, pageSize: 1 })
    if (!page1.ok) throw new Error(page1.error)
    expect(page1.data.total).toBe(2)
    expect(page1.data.leads.map((lead) => lead.name)).toEqual(['Old win']) // most recently closed first
    const page2 = await leadList.olderLeadsAction({ page: 2, pageSize: 1 })
    expect(page2.ok && page2.data.leads.map((lead) => lead.name)).toEqual(['Old loss'])
    expect((await leadList.olderLeadsAction({ query: '765 43' })).ok && (await leadList.olderLeadsAction({ query: '765 43' }))).toMatchObject({
      data: { total: 1, leads: [{ id: oldLoss }] },
    })
    expect(await leadList.olderLeadsAction({ stage: 'Lost' })).toMatchObject({ ok: true, data: { total: 1 } })
    expect(await leadList.olderLeadsAction({ stage: 'Contacted' })).toMatchObject({ ok: true, data: { total: 0 } })
    expect(await leadList.olderLeadsAction({ query: '100%_' })).toMatchObject({ ok: true, data: { total: 0 } })

    // Reports reaching back a year get the older ones created in the period.
    const report = await leadList.reportLeadsAction(new Date(Date.now() - 250 * 86_400_000).toISOString())
    expect(report.ok && report.data.map((lead) => lead.name)).toEqual(['Old win'])
    expect((await leadList.reportLeadsAction(null)).ok && (await leadList.reportLeadsAction(null))).toMatchObject({ data: expect.arrayContaining([expect.objectContaining({ id: oldLoss })]) })

    // Opening one by id works within scope only.
    expect(await leadList.loadLeadAction(oldWin)).toMatchObject({ ok: true, data: { name: 'Old win' } })
    as('otherManager')
    expect(await leadList.loadLeadAction(oldWin)).toMatchObject({ ok: false })
    expect(await leadList.olderLeadsAction({})).toMatchObject({ ok: true, data: { total: 1 } })
  })

  it('gives each person a private calendar link of the viewings they run', async () => {
    const leadId = await addLead({ name: 'Calendar client' })
    const archivedLead = await addLead({ name: 'Archived client', archivedAt: new Date() })
    const soon = new Date(Date.now() + 2 * 86_400_000)
    await db.insert(schema.viewings).values([
      { id: randomUUID(), leadId, location: 'Marina Gate', scheduledAt: soon, agentId: people.agent.id, teamId: teamA },
      { id: randomUUID(), leadId, location: 'Old one', scheduledAt: new Date(Date.now() - 200 * 86_400_000), agentId: people.agent.id, teamId: teamA },
      { id: randomUUID(), leadId: archivedLead, location: 'Hidden', scheduledAt: soon, agentId: people.agent.id, teamId: teamA },
      { id: randomUUID(), leadId, location: 'Manager runs this', scheduledAt: soon, agentId: people.manager.id, teamId: teamA },
    ])

    as('agent')
    expect(await calendar.calendarLinkStatusAction()).toMatchObject({ ok: true, data: { active: false } })
    const made = await calendar.createCalendarLinkAction()
    if (!made.ok) throw new Error(made.error)
    const [stored] = await db.select().from(schema.calendarFeeds)
    expect(stored.tokenHash).not.toContain(made.data.token) // only the hash is kept
    expect((await links.calendarOwner(`${made.data.token}.ics`))?.user.id).toBe(people.agent.id)
    const viewings = await links.calendarViewings(people.agent.id)
    expect(viewings.map((v) => v.location)).toEqual(['Marina Gate'])

    // The feed route serves it as a calendar; unknown links get 404.
    const route = await import('@/app/(frontend)/api/calendar/[token]/route')
    const response = await route.GET(new Request('http://localhost/api/calendar/x'), { params: Promise.resolve({ token: `${made.data.token}.ics` }) })
    expect(response.headers.get('content-type')).toContain('text/calendar')
    const ics = await response.text()
    expect(ics).toContain('SUMMARY:Viewing: Marina Gate (Calendar client)')
    expect(ics).not.toContain('Hidden')
    expect(ics).not.toContain('Manager runs this')
    const missing = await route.GET(new Request('http://localhost/api/calendar/x'), { params: Promise.resolve({ token: 'cal_nope' }) })
    expect(missing.status).toBe(404)

    // A new link replaces the old one; turning it off stops it.
    const again = await calendar.createCalendarLinkAction()
    if (!again.ok) throw new Error(again.error)
    expect(await links.calendarOwner(made.data.token)).toBeUndefined()
    expect(await calendar.revokeCalendarLinkAction()).toMatchObject({ ok: true })
    expect(await links.calendarOwner(again.data.token)).toBeUndefined()
    // Inactive staff's links stop working.
    as('manager')
    const managerLink = await calendar.createCalendarLinkAction()
    if (!managerLink.ok) throw new Error(managerLink.error)
    await db.update(schema.users).set({ active: false }).where(eq(schema.users.id, people.manager.id))
    expect(await links.calendarOwner(managerLink.data.token)).toBeUndefined()
  })
})
