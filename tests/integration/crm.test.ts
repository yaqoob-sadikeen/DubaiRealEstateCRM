// Integration tests: the real Server Actions and data loading against a real
// MySQL test database. They check permissions, validation and the audit log.
//
// Needs TEST_DATABASE_URL pointing at a database whose name ends in "_test"
// (it is wiped). Without it, these tests are skipped.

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

// The "signed-in person" for each action call.
const session = vi.hoisted(() => ({ user: null as DbUser | null }))
vi.mock('@/lib/app-auth', () => ({ getCurrentAppUser: async () => session.user }))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '10.0.0.1' }),
  cookies: async () => ({ get: () => undefined }),
}))

type Db = typeof import('@/db')['db']
type Schema = typeof import('@/db/schema')
type Actions = typeof import('@/app/(frontend)/actions')
type Data = typeof import('@/lib/crm-data')

describe.skipIf(!enabled)('CRM with a real database', () => {
  let db: Db
  let schema: Schema
  let actions: Actions
  let data: Data
  const people = {} as Record<'admin' | 'managerA' | 'agentA1' | 'agentA2' | 'managerB' | 'agentB' | 'pending', DbUser>
  const teams = { A: randomUUID(), B: randomUUID() }
  const as = (who: keyof typeof people) => {
    session.user = people[who]
  }

  beforeAll(async () => {
    ;({ db } = await import('@/db'))
    schema = await import('@/db/schema')
    actions = await import('@/app/(frontend)/actions')
    data = await import('@/lib/crm-data')
    const { migrate } = await import('drizzle-orm/mysql2/migrator')
    await migrate(db, { migrationsFolder: 'drizzle' })
  })

  afterAll(async () => {
    const pool = (db as unknown as { $client: { end: () => Promise<void> } }).$client
    await pool?.end?.()
  })

  beforeEach(async () => {
    // Fresh data for every test.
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
      'private_notes',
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
    const add = async (key: keyof typeof people, role: 'admin' | 'manager' | 'agent', team: string | null, active = true) => {
      const row = { id: randomUUID(), email: `${key}@example.test`, name: `Person ${key}`, role, teamId: team, active, languages: [] }
      await db.insert(schema.users).values(row)
      people[key] = (await db.select().from(schema.users).where(eq(schema.users.id, row.id)))[0]
    }
    await add('admin', 'admin', teams.A)
    await add('managerA', 'manager', teams.A)
    await add('agentA1', 'agent', teams.A)
    await add('agentA2', 'agent', teams.A)
    await add('managerB', 'manager', teams.B)
    await add('agentB', 'agent', teams.B)
    await add('pending', 'agent', null, false)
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

  it('shows each role only what it may see', async () => {
    await createAs('agentA1', { name: 'A1 lead' })
    await createAs('agentA2', { name: 'A2 lead' })
    await createAs('managerB', { name: 'B lead' })
    const names = async (who: keyof typeof people) =>
      (await data.loadCRMData(people[who])).leads.map((lead) => lead.name).sort()
    expect(await names('admin')).toEqual(['A1 lead', 'A2 lead', 'B lead'])
    expect(await names('managerA')).toEqual(['A1 lead', 'A2 lead'])
    expect(await names('agentA1')).toEqual(['A1 lead'])
    expect(await names('managerB')).toEqual(['B lead'])
  })

  it('keeps an agent’s new lead assigned to them', async () => {
    const lead = await createAs('agentA1')
    expect(lead.agentId).toBe(people.agentA1.id)
  })

  it('gives a manager’s new lead to the manager unless they pick someone', async () => {
    const own = await createAs('managerA')
    expect(own.agentId).toBe(people.managerA.id)
    const picked = await createAs('managerA', { agentId: people.agentA1.id })
    expect(picked.agentId).toBe(people.agentA1.id)
    // Clearing the owner is not possible: the lead goes back to whoever saves it.
    as('managerA')
    const cleared = await actions.saveLeadAction({ ...picked, agentId: null })
    expect(cleared.ok && cleared.data.agentId).toBe(people.managerA.id)
  })

  it('validates lead fields on the server', async () => {
    as('managerA')
    const bad = async (over: Record<string, unknown>) => {
      const result = await actions.saveLeadAction(newLead(over))
      return result.ok ? 'saved' : result.error
    }
    expect(await bad({ name: '  ' })).toMatch(/name/)
    expect(await bad({ phone: '12' })).toMatch(/phone/)
    expect(await bad({ email: 'not-an-email' })).toMatch(/email/)
    expect(await bad({ budgetMin: 3_000_000, budget: 1_000_000 })).toMatch(/minimum budget/)
    expect(await bad({ stage: 'Sold' })).toMatch(/stage/)
    expect(await bad({ currency: 'BTC' })).toMatch(/currency/)
  })

  it('refuses to assign an agent from another team', async () => {
    as('managerA')
    const result = await actions.saveLeadAction(newLead({ agentId: people.agentB.id }))
    expect(result.ok).toBe(false)
  })

  it('stops an agent from editing someone else’s lead', async () => {
    const lead = await createAs('agentA2')
    as('agentA1')
    const result = await actions.saveLeadAction({ ...lead, name: 'Hijacked' })
    expect(result.ok).toBe(false)
  })

  it('records lead changes in the audit log', async () => {
    const lead = await createAs('managerA', { name: 'Audited' })
    as('managerA')
    const saved = await actions.saveLeadAction({ ...lead, stage: 'Contacted', agentId: people.agentA1.id })
    expect(saved.ok).toBe(true)
    const entries = await db.select().from(schema.auditLog)
    const update = entries.find((entry) => entry.action === 'lead.update')
    expect(entries.some((entry) => entry.action === 'lead.create')).toBe(true)
    expect(update?.changes).toMatchObject({ stage: ['new', 'contacted'], agent: ['Person managerA', 'Person agentA1'] })
    expect(update?.ip).toBe('10.0.0.1')
  })

  it('lets only managers and admins archive, within their team', async () => {
    const lead = await createAs('agentA1')
    as('agentA1')
    expect((await actions.archiveLeadAction(lead.id)).ok).toBe(false)
    as('managerB')
    expect((await actions.archiveLeadAction(lead.id)).ok).toBe(false)
    as('managerA')
    expect((await actions.archiveLeadAction(lead.id)).ok).toBe(true)
    expect((await data.loadCRMData(people.admin)).leads).toHaveLength(0)
  })

  it('imports a spreadsheet, skipping duplicates and invalid rows', async () => {
    await createAs('managerA', { phone: '+971 50 999 0000' })
    as('managerA')
    const result = await actions.importLeadsAction([
      { name: 'New One', phone: '+971 55 111 2222', source: 'bayut', budget: 1_500_000 },
      { name: 'Duplicate', phone: '+971 50 999 0000' },
      { name: 'Repeat in file', phone: '+971 55 111 2222' },
      { name: '', phone: '+971 55 333 4444' },
    ])
    expect(result.ok && result.data).toMatchObject({ created: 1 })
    expect(result.ok && result.data.duplicates).toHaveLength(2)
    expect(result.ok && result.data.errors).toEqual([{ row: 5, message: expect.stringMatching(/name/) }])
  })

  it('gives document links to managers but not agents', async () => {
    const lead = await createAs('agentA1')
    await db.insert(schema.protectedDocuments).values({
      title: 'passport.pdf',
      documentType: 'passport',
      leadId: String(lead.id),
      teamId: teams.A,
      uploadedById: people.agentA1.id,
      fileName: 'passport.pdf',
      mimeType: 'application/pdf',
      fileSize: 100,
      storageKey: 'protected-documents/none',
    })
    const agentView = await data.loadLeadDetail(people.agentA1, String(lead.id))
    const managerView = await data.loadLeadDetail(people.managerA, String(lead.id))
    expect(agentView?.documents[0]?.url).toBeUndefined()
    expect(managerView?.documents[0]?.url).toMatch(/^\/api\/documents\//)
  })

  it('protects staff management', async () => {
    as('managerA')
    expect((await actions.updateStaffAction(people.pending.id, 'Agent', true)).ok).toBe(false)
    expect((await actions.addStaffAction('X', 'x@example.test', 'Agent')).ok).toBe(false)
    as('admin')
    expect((await actions.updateStaffAction(people.admin.id, 'Agent', true)).ok).toBe(false) // can't demote self
    const approved = await actions.updateStaffAction(people.pending.id, 'Agent', true)
    expect(approved.ok && approved.data.active).toBe(true)
    const entry = (await db.select().from(schema.auditLog)).find((e) => e.action === 'staff.update')
    expect(entry?.summary).toMatch(/^Approved/)
  })

  it('shows the audit log to admins only', async () => {
    await createAs('managerA')
    as('managerA')
    expect((await actions.loadAuditLogAction({})).ok).toBe(false)
    as('admin')
    const log = await actions.loadAuditLogAction({ category: 'lead' })
    expect(log.ok && log.data.items.map((item) => item.action)).toEqual(['lead.create'])
  })

  it('moves tasks only within scope', async () => {
    const lead = await createAs('agentA1')
    as('agentA1')
    const task = await actions.saveTaskAction(lead.id, 'Call back', new Date(Date.now() + 3_600_000).toISOString())
    expect(task.ok).toBe(true)
    as('agentA2')
    expect((await actions.setTaskStatusAction(task.ok ? task.data : '', true)).ok).toBe(false)
    as('managerA')
    expect((await actions.setTaskStatusAction(task.ok ? task.data : '', true)).ok).toBe(true)
  })
})
