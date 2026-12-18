// Integration tests for Phase 2: duplicates, inventory, viewings, templates,
// lead routing and the inbound-lead API, against a real MySQL test database.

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

const session = vi.hoisted(() => ({ user: null as DbUser | null }))
vi.mock('@/lib/app-auth', () => ({ getCurrentAppUser: async () => session.user }))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '10.0.0.2' }),
  cookies: async () => ({ get: () => undefined }),
}))

type Db = typeof import('@/db')['db']
type Schema = typeof import('@/db/schema')
type Actions = typeof import('@/app/(frontend)/actions')
type Inbound = typeof import('@/app/(frontend)/api/leads/inbound/route')

describe.skipIf(!enabled)('Phase 2 with a real database', () => {
  let db: Db
  let schema: Schema
  let actions: Actions
  let inbound: Inbound
  const people = {} as Record<'admin' | 'managerA' | 'agentA1' | 'agentA2' | 'agentA3' | 'managerB', DbUser>
  const teams = { A: randomUUID(), B: randomUUID() }
  const as = (who: keyof typeof people) => {
    session.user = people[who]
  }

  beforeAll(async () => {
    ;({ db } = await import('@/db'))
    schema = await import('@/db/schema')
    actions = await import('@/app/(frontend)/actions')
    inbound = await import('@/app/(frontend)/api/leads/inbound/route')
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
      'push_deliveries',
      'push_subscriptions',
      'audit_log',
      'deals',
      'kyc_records',
      'property_photos',
      'viewings',
      'properties',
      'message_templates',
      'integration_keys',
      'lead_properties',
      'activities',
      'crm_tasks',
      'protected_documents',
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
    const add = async (key: keyof typeof people, role: 'admin' | 'manager' | 'agent', team: string, name = `Person ${key}`) => {
      const row = { id: randomUUID(), email: `${key}@example.test`, name, role, teamId: team, active: true, languages: [] }
      await db.insert(schema.users).values(row)
      people[key] = (await db.select().from(schema.users).where(eq(schema.users.id, row.id)))[0]
    }
    await add('admin', 'admin', teams.A)
    await add('managerA', 'manager', teams.A)
    await add('agentA1', 'agent', teams.A, 'Agent Amal')
    await add('agentA2', 'agent', teams.A, 'Agent Bilal')
    await add('agentA3', 'agent', teams.A, 'Agent Chen')
    await add('managerB', 'manager', teams.B)
  })

  const newLead = (over: Record<string, unknown> = {}) =>
    ({
      id: `new-${randomUUID()}`,
      name: 'Test Client',
      phone: '+971 50 123 4567',
      email: '',
      source: 'Bayut',
      stage: 'New',
      budget: 2_000_000,
      currency: 'AED',
      purpose: 'Investment',
      financing: 'Unknown',
      agent: '',
      agentId: null,
      ...over,
    }) as never
  const createAs = async (who: keyof typeof people, over: Record<string, unknown> = {}) => {
    as(who)
    const result = await actions.saveLeadAction(newLead(over))
    if (!result.ok) throw new Error(result.error)
    return result.data
  }

  it('spots duplicates by phone in any format, hiding leads the person can’t see', async () => {
    await createAs('agentA1', { name: 'Original', phone: '+971 50 123 4567' })
    as('managerA')
    const visible = await actions.findDuplicatesAction({ phone: '050 123 4567' })
    expect(visible.ok && visible.data[0]).toMatchObject({ name: 'Original', matchedOn: 'phone' })
    as('managerB')
    const hidden = await actions.findDuplicatesAction({ phone: '00971501234567' })
    expect(hidden.ok && hidden.data[0]).toMatchObject({ id: null, name: null, matchedOn: 'phone' })
    as('agentA2')
    const none = await actions.findDuplicatesAction({ phone: '+971 55 000 0000' })
    expect(none.ok && none.data).toEqual([])
  })

  it('lets anyone add properties but only managers or the creator edit them', async () => {
    as('agentA1')
    const created = await actions.savePropertyAction({ title: 'Marina 2BR', area: 'Dubai Marina', priceAED: 2_400_000, bedrooms: 2 })
    expect(created.ok).toBe(true)
    const property = created.ok ? created.data : (null as never)
    as('agentA2')
    expect((await actions.savePropertyAction({ ...property, priceAED: 1 })).ok).toBe(false)
    expect((await actions.deletePropertyAction(property.id)).ok).toBe(false)
    as('agentA1')
    expect((await actions.savePropertyAction({ ...property, priceAED: 2_300_000 })).ok).toBe(true)
    as('managerA')
    expect((await actions.deletePropertyAction(property.id)).ok).toBe(true)
  })

  it('validates properties', async () => {
    as('agentA1')
    const bad = async (over: Record<string, unknown>) => {
      const result = await actions.savePropertyAction({ title: 'X', area: 'JVC', priceAED: 1_000_000, bedrooms: 1, ...over } as never)
      return result.ok ? 'saved' : result.error
    }
    expect(await bad({ priceAED: 0 })).toMatch(/price/)
    expect(await bad({ bedrooms: -1 })).toMatch(/bedrooms/)
    expect(await bad({ propertyType: 'castle' })).toMatch(/type/)
    expect(await bad({ area: '' })).toMatch(/area/)
  })

  it('schedules a viewing, moves the lead to Viewing, and logs the result', async () => {
    const lead = await createAs('managerA', { agentId: people.agentA1.id })
    as('agentA1')
    const property = await actions.savePropertyAction({ title: 'Marina 2BR', area: 'Dubai Marina', priceAED: 2_000_000, bedrooms: 2 })
    const scheduled = await actions.scheduleViewingAction({
      leadId: lead.id,
      propertyId: property.ok ? property.data.id : null,
      scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
    })
    expect(scheduled.ok && scheduled.data.lead?.stage).toBe('Viewing')
    expect(scheduled.ok && scheduled.data.viewing).toMatchObject({ agentName: 'Agent Amal', propertyTitle: 'Marina 2BR' })
    const viewingId = scheduled.ok ? scheduled.data.viewing.id : ''
    // Another agent can't see or change it.
    as('agentA2')
    expect((await actions.updateViewingAction(viewingId, { status: 'cancelled' })).ok).toBe(false)
    as('agentA1')
    const done = await actions.updateViewingAction(viewingId, { status: 'completed', outcome: 'Loved the view' })
    expect(done.ok && done.data.status).toBe('completed')
    const logged = await db.select().from(schema.activities).where(eq(schema.activities.leadId, String(lead.id)))
    expect(logged.some((a) => a.type === 'viewing' && a.notes?.includes('Loved the view'))).toBe(true)
  })

  it('requires a property or a location for a viewing', async () => {
    const lead = await createAs('agentA1')
    as('agentA1')
    const result = await actions.scheduleViewingAction({ leadId: lead.id, scheduledAt: new Date().toISOString() })
    expect(result.ok).toBe(false)
  })

  it('lets only admins change templates and routing', async () => {
    as('managerA')
    expect((await actions.saveTemplatesAction([{ name: 'Hi', body: 'Hello {client}' }])).ok).toBe(false)
    expect((await actions.setAssignmentModeAction(teams.A, 'round-robin')).ok).toBe(false)
    as('admin')
    const saved = await actions.saveTemplatesAction([{ name: 'Hi', body: 'Hello {client}' }])
    expect(saved.ok && saved.data.map((t) => t.name)).toEqual(['Hi'])
    expect((await actions.setAssignmentModeAction(teams.A, 'sideways')).ok).toBe(false)
  })

  it('shares imported leads round-robin between the team’s agents', async () => {
    as('admin')
    await actions.setAssignmentModeAction(teams.A, 'round-robin')
    const result = await actions.importLeadsAction([
      { name: 'One', phone: '+971 55 100 0001' },
      { name: 'Two', phone: '+971 55 100 0002' },
      { name: 'Three', phone: '+971 55 100 0003' },
      { name: 'Four', phone: '+971 55 100 0004' },
    ], people.managerA.id) // admins choose the manager's team that gets them
    expect(result.ok && result.data.created).toBe(4)
    const rows = await db.select().from(schema.leads)
    const owners = ['One', 'Two', 'Three', 'Four'].map((name) => rows.find((r) => r.name === name)?.assignedAgentId)
    expect(owners).toEqual([people.agentA1.id, people.agentA2.id, people.agentA3.id, people.agentA1.id])
  })

  it('gives least-busy routing to the agent with the fewest open leads', async () => {
    await createAs('managerA', { agentId: people.agentA1.id, phone: '+971 55 200 0001' })
    await createAs('managerA', { agentId: people.agentA2.id, phone: '+971 55 200 0002' })
    as('admin')
    await actions.setAssignmentModeAction(teams.A, 'least-busy')
    await actions.importLeadsAction([{ name: 'Next', phone: '+971 55 200 0003' }], people.managerA.id)
    const [next] = await db.select().from(schema.leads).where(eq(schema.leads.name, 'Next'))
    expect(next.assignedAgentId).toBe(people.agentA3.id)
  })

  describe('inbound lead API', () => {
    const post = (key: string | null, body: unknown) =>
      inbound.POST(
        new Request('http://localhost/api/leads/inbound', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
          body: JSON.stringify(body),
        }),
      )
    const createKey = async () => {
      as('admin')
      const result = await actions.createIntegrationKeyAction({ name: 'Bayut feed', source: 'Bayut', teamId: teams.A })
      if (!result.ok) throw new Error(result.error)
      return result.data.key
    }

    it('rejects missing, wrong and revoked keys', async () => {
      expect((await post(null, {})).status).toBe(401)
      expect((await post('svk_not-a-real-key', {})).status).toBe(401)
      const key = await createKey()
      const [row] = await db.select().from(schema.integrationKeys)
      expect(row.keyHash).not.toContain(key) // only a fingerprint is stored
      as('admin')
      await actions.revokeIntegrationKeyAction(row.id)
      expect((await post(key, { name: 'X', phone: '+971 50 000 0001' })).status).toBe(401)
    })

    it('creates a lead, routes it and schedules a fast follow-up', async () => {
      as('admin')
      await actions.setAssignmentModeAction(teams.A, 'round-robin')
      const key = await createKey()
      const response = await post(key, {
        full_name: 'Portal Lead',
        mobile: '+971 52 555 0101',
        email: 'portal@example.test',
        message: 'Interested in 2BR',
        budget: '2.5M',
        listing_reference: 'BY-12345',
      })
      expect(response.status).toBe(201)
      const body = await response.json()
      expect(body).toMatchObject({ ok: true, duplicate: false, assignedTo: 'Agent Amal' })
      const [lead] = await db.select().from(schema.leads).where(eq(schema.leads.id, body.leadId))
      expect(lead).toMatchObject({ source: 'Bayut', budget: 2_500_000, teamId: teams.A, sourceDetail: 'Bayut feed · BY-12345' })
      expect(lead.nextFollowUp!.getTime() - Date.now()).toBeLessThan(16 * 60_000)
      const notes = await db.select().from(schema.activities).where(eq(schema.activities.leadId, body.leadId))
      expect(notes[0]).toMatchObject({ authorId: null })
      expect(notes[0].notes).toContain('Interested in 2BR')
    })

    it('adds a repeat enquiry to the existing lead and reopens it if lost', async () => {
      const key = await createKey()
      const lead = await createAs('managerA', { phone: '+971 52 555 0202', stage: 'Lost', lostReason: 'Not interested' })
      const response = await post(key, { name: 'Same Person', phone: '052 555 0202', message: 'Back again' })
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ duplicate: true, leadId: lead.id })
      const [row] = await db.select().from(schema.leads).where(eq(schema.leads.id, String(lead.id)))
      expect(row).toMatchObject({ stage: 'new', lostReason: null })
      expect((await db.select().from(schema.leads)).length).toBe(1)
    })

    it('rejects invalid leads with a clear message', async () => {
      const key = await createKey()
      const response = await post(key, { name: 'No phone' })
      expect(response.status).toBe(422)
      expect((await response.json()).error).toMatch(/phone/)
    })
  })
})
