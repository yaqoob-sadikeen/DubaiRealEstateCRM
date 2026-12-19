// Integration tests for Phase 3: deals and commission, payment schedules, KYC
// records, property photos and first-contact times, against a real MySQL test database.

import { randomUUID } from 'crypto'
import { existsSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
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
const storageDir = mkdtempSync(path.join(tmpdir(), 'svish-phase3-'))
process.env.STORAGE_DIR = storageDir

const session = vi.hoisted(() => ({ user: null as DbUser | null }))
vi.mock('@/lib/app-auth', () => ({ getCurrentAppUser: async () => session.user }))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '10.0.0.3' }),
  cookies: async () => ({ get: () => undefined }),
}))

type Db = typeof import('@/db')['db']
type Schema = typeof import('@/db/schema')
type Actions = typeof import('@/app/(frontend)/actions')
type Deals = typeof import('@/app/(frontend)/deal-actions')
type Compliance = typeof import('@/app/(frontend)/compliance-actions')
type Photos = typeof import('@/app/(frontend)/property-actions')
type PhotoRoute = typeof import('@/app/(frontend)/api/property-photos/[id]/route')
type Data = typeof import('@/lib/crm-data')

// The smallest valid PNG header (enough for the type check).
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])

describe.skipIf(!enabled)('Phase 3 with a real database', () => {
  let db: Db
  let schema: Schema
  let actions: Actions
  let deals: Deals
  let compliance: Compliance
  let photos: Photos
  let photoRoute: PhotoRoute
  let data: Data
  const people = {} as Record<'admin' | 'managerA' | 'agentA1' | 'agentA2' | 'managerB', DbUser>
  const teams = { A: randomUUID(), B: randomUUID() }
  const as = (who: keyof typeof people | null) => {
    session.user = who ? people[who] : null
  }

  beforeAll(async () => {
    ;({ db } = await import('@/db'))
    schema = await import('@/db/schema')
    actions = await import('@/app/(frontend)/actions')
    deals = await import('@/app/(frontend)/deal-actions')
    compliance = await import('@/app/(frontend)/compliance-actions')
    photos = await import('@/app/(frontend)/property-actions')
    photoRoute = await import('@/app/(frontend)/api/property-photos/[id]/route')
    data = await import('@/lib/crm-data')
    const { migrate } = await import('drizzle-orm/mysql2/migrator')
    await migrate(db, { migrationsFolder: 'drizzle' })
  })

  afterAll(async () => {
    const pool = (db as unknown as { $client: { end: () => Promise<void> } }).$client
    await pool?.end?.()
    rmSync(storageDir, { recursive: true, force: true })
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

  const leadOf = async (who: 'agentA1' | 'agentA2', stage = 'Qualified') => {
    as(who)
    const result = await actions.saveLeadAction({
      id: `new-${randomUUID()}`,
      name: `Client of ${who}`,
      phone: `+971 50 ${Math.floor(1_000_000 + Math.random() * 8_999_999)}`,
      email: '',
      source: 'Bayut',
      stage,
      budget: 2_500_000,
      currency: 'AED',
      purpose: 'Investment',
      financing: 'Unknown',
      agent: '',
      agentId: null,
    } as never)
    if (!result.ok) throw new Error(result.error)
    return String(result.data.id)
  }
  const propertyAs = async (who: keyof typeof people) => {
    as(who)
    const result = await actions.savePropertyAction({ title: 'Marina Vista 1204', area: 'Dubai Marina', priceAED: 2_400_000, bedrooms: 2 })
    if (!result.ok) throw new Error(result.error)
    return result.data.id
  }
  const leadRow = async (id: string) => (await db.select().from(schema.leads).where(eq(schema.leads.id, id)))[0]
  const propertyRow = async (id: string) => (await db.select().from(schema.properties).where(eq(schema.properties.id, id)))[0]

  it('creates a deal with standard commission for agents, winning the lead and reserving the property', async () => {
    const leadId = await leadOf('agentA1')
    const propertyId = await propertyAs('managerA')
    as('agentA1')
    const result = await deals.saveDealAction({
      leadId,
      propertyId,
      title: 'Marina Vista 1204',
      dealType: 'secondary',
      priceAED: 2_400_000,
      commissionPct: 10, // agents can't set terms: ignored
      agentSharePct: 100,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.deal).toMatchObject({
      stage: 'reserved',
      commissionPct: 2,
      commissionAED: 48_000,
      agentSharePct: 50,
      agentId: people.agentA1.id,
      teamId: teams.A,
      propertyTitle: 'Marina Vista 1204',
    })
    expect(result.data.lead?.stage).toBe('Won')
    expect(result.data.property).toEqual({ id: propertyId, status: 'reserved' })
    expect((await leadRow(leadId)).stage).toBe('won')
    expect((await propertyRow(propertyId)).status).toBe('reserved')
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'deal.create'))
    expect(log).toHaveLength(1)
  })

  it('keeps deals inside the right people’s view', async () => {
    const otherLead = await leadOf('agentA2')
    as('agentA1')
    expect(await deals.saveDealAction({ leadId: otherLead, title: 'X', dealType: 'secondary', priceAED: 1_000_000 })).toMatchObject({
      ok: false,
      error: 'This lead is not available to you.',
    })
    as('agentA2')
    const created = await deals.saveDealAction({ leadId: otherLead, title: 'Bilal deal', dealType: 'rental', priceAED: 120_000 })
    if (!created.ok) throw new Error(created.error)
    expect(created.data.deal.commissionPct).toBe(5)
    as('agentA1')
    expect(await data.loadDeals(people.agentA1)).toEqual([])
    expect((await deals.saveDealAction({ ...created.data.deal, id: created.data.deal.id, stage: 'completed' })).ok).toBe(false)
    as('managerB')
    expect(await data.loadDeals(people.managerB)).toEqual([])
    expect((await deals.saveDealPaymentAction(created.data.deal.id, { label: 'Deposit', amountAED: 1000 })).ok).toBe(false)
    expect((await data.loadDeals(people.managerA)).map((deal) => deal.title)).toEqual(['Bilal deal'])
  })

  it('lets managers set terms, complete the deal and record commission', async () => {
    const leadId = await leadOf('agentA1')
    const propertyId = await propertyAs('managerA')
    as('agentA1')
    const created = await deals.saveDealAction({ leadId, propertyId, title: 'Unit 1204', dealType: 'off-plan', priceAED: 2_000_000 })
    if (!created.ok) throw new Error(created.error)
    expect(created.data.deal.commissionPct).toBe(5)
    as('managerA')
    const base = { ...created.data.deal, leadId }
    expect(await deals.saveDealAction({ ...base, commissionPct: 4, commissionReceivedAED: 90_000 })).toMatchObject({
      ok: false,
      error: 'The commission received is more than the commission.',
    })
    expect(await deals.saveDealAction({ ...base, stage: 'cancelled' })).toMatchObject({ ok: false, error: 'Say why the deal was cancelled.' })
    const done = await deals.saveDealAction({ ...base, stage: 'completed', commissionPct: 4, agentSharePct: 40, commissionReceivedAED: 80_000 })
    if (!done.ok) throw new Error(done.error)
    expect(done.data.deal).toMatchObject({ stage: 'completed', commissionAED: 80_000, agentSharePct: 40, commissionReceivedAED: 80_000 })
    expect(done.data.deal.closedAt).not.toBeNull()
    expect(done.data.lead).toBeNull() // already Won since the deal was created
    expect((await leadRow(leadId)).stage).toBe('won')
    expect((await propertyRow(propertyId)).status).toBe('sold')
    const updates = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'deal.update'))
    expect(updates[0].changes).toMatchObject({ stage: ['reserved', 'completed'], commissionPct: [5, 4] })
  })

  it('frees a reserved property when the deal is cancelled', async () => {
    const leadId = await leadOf('agentA1')
    const propertyId = await propertyAs('managerA')
    as('agentA1')
    const created = await deals.saveDealAction({ leadId, propertyId, title: 'Unit 9', dealType: 'secondary', priceAED: 2_400_000 })
    if (!created.ok) throw new Error(created.error)
    const cancelled = await deals.saveDealAction({ ...created.data.deal, leadId, stage: 'cancelled', cancelReason: 'Mortgage refused' })
    expect(cancelled.ok && cancelled.data.deal.cancelReason).toBe('Mortgage refused')
    expect((await propertyRow(propertyId)).status).toBe('available')
  })

  it('keeps a payment schedule, and only managers delete deals', async () => {
    const leadId = await leadOf('agentA1')
    as('agentA1')
    const created = await deals.saveDealAction({ leadId, title: 'Unit 3', dealType: 'off-plan', priceAED: 1_500_000 })
    if (!created.ok) throw new Error(created.error)
    const dealId = created.data.deal.id
    expect(await deals.saveDealPaymentAction(dealId, { label: '', amountAED: 10 })).toMatchObject({ ok: false })
    const added = await deals.saveDealPaymentAction(dealId, { label: 'Booking deposit 10%', amountAED: 150_000, dueAt: '2026-12-01T08:00:00Z' })
    if (!added.ok) throw new Error(added.error)
    const payment = added.data.payments[0]
    expect(payment).toMatchObject({ label: 'Booking deposit 10%', amountAED: 150_000, status: 'pending', receivedAt: null })
    const paid = await deals.saveDealPaymentAction(dealId, { ...payment, status: 'received' })
    expect(paid.ok && paid.data.payments[0].receivedAt).toBeTruthy()
    expect(await deals.deleteDealAction(dealId)).toMatchObject({ ok: false, error: 'Only managers and administrators can delete deals.' })
    as('managerA')
    expect((await deals.deleteDealAction(dealId)).ok).toBe(true)
    expect(await db.select().from(schema.bookingPayments)).toEqual([])
  })

  it('records KYC checks with who and when, without logging the source of funds', async () => {
    const leadId = await leadOf('agentA1')
    as('agentA1')
    const created = await deals.saveDealAction({ leadId, title: 'Unit 5', dealType: 'secondary', priceAED: 900_000 })
    if (!created.ok) throw new Error(created.error)
    expect(created.data.deal.kycComplete).toBe(false)
    const first = await compliance.saveKycAction(leadId, {
      checks: ['id-document', 'pep-screening', 'not-a-check'],
      riskLevel: 'low',
      sourceOfFunds: 'Salary from Emirates NBD',
      pepMatch: false,
      sanctionsMatch: false,
    })
    if (!first.ok) throw new Error(first.error)
    expect(Object.keys(first.data.checks).sort()).toEqual(['id-document', 'pep-screening'])
    expect(first.data.checks['id-document']?.by).toBe('Person agentA1')
    const stamped = first.data.checks['id-document']?.at
    as('managerA')
    const all = ['id-document', 'proof-of-address', 'source-of-funds', 'pep-screening', 'sanctions-screening']
    const second = await compliance.saveKycAction(leadId, { checks: all, riskLevel: 'low', sourceOfFunds: 'Salary', pepMatch: false, sanctionsMatch: false })
    if (!second.ok) throw new Error(second.error)
    expect(second.data.checks['id-document']).toEqual({ at: stamped, by: 'Person agentA1' })
    expect(second.data.checks['sanctions-screening']?.by).toBe('Person managerA')
    expect((await data.loadDeals(people.managerA))[0].kycComplete).toBe(true)
    const detail = await data.loadLeadDetail(people.agentA1, leadId)
    expect(detail?.kyc.riskLevel).toBe('low')
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'lead.kyc'))
    expect(log).toHaveLength(2)
    expect(JSON.stringify(log)).not.toContain('Emirates NBD')
    as('agentA2')
    expect(await compliance.saveKycAction(leadId, { checks: [], riskLevel: null, sourceOfFunds: '', pepMatch: false, sanctionsMatch: false })).toMatchObject({
      ok: false,
      error: 'This lead is not available to you.',
    })
    expect((await compliance.saveKycAction(leadId, { checks: [], riskLevel: 'extreme', sourceOfFunds: '', pepMatch: false, sanctionsMatch: false })).ok).toBe(false)
  })

  it('stores property photos privately, checks they are images, and cleans up files', async () => {
    const propertyId = await propertyAs('agentA1')
    const form = (bytes: Buffer, name = 'photo.png') => {
      const body = new FormData()
      body.set('propertyId', propertyId)
      body.set('file', new File([new Uint8Array(bytes)], name, { type: 'image/png' }))
      return body
    }
    as('agentA2')
    expect((await photos.uploadPropertyPhotoAction(form(PNG))).ok).toBe(false) // not the creator
    as('agentA1')
    expect(await photos.uploadPropertyPhotoAction(form(Buffer.from('not really an image'), 'fake.png'))).toMatchObject({
      ok: false,
      error: 'Upload a JPEG, PNG or WebP photo.',
    })
    const first = await photos.uploadPropertyPhotoAction(form(PNG))
    const second = await photos.uploadPropertyPhotoAction(form(PNG))
    if (!first.ok || !second.ok) throw new Error('upload failed')
    expect(second.data).toHaveLength(2)
    const [one, two] = second.data
    expect((await data.loadProperties())[0].photos.map((photo) => photo.id)).toEqual([one.id, two.id])

    // Any signed-in staff member can see photos; nobody else.
    const get = (id: string) => photoRoute.GET(new Request(`http://localhost/api/property-photos/${id}`), { params: Promise.resolve({ id }) })
    as('managerB')
    const ok = await get(one.id)
    expect(ok.status).toBe(200)
    expect(ok.headers.get('content-type')).toBe('image/png')
    expect(Buffer.from(await ok.arrayBuffer()).equals(PNG)).toBe(true)
    as(null)
    expect((await get(one.id)).status).toBe(401)

    as('agentA1')
    const covered = await photos.setCoverPhotoAction(two.id)
    expect(covered.ok && covered.data.map((photo) => photo.id)).toEqual([two.id, one.id])
    const [row] = await db.select().from(schema.propertyPhotos).where(eq(schema.propertyPhotos.id, one.id))
    const file = path.join(storageDir, row.storageKey)
    expect(existsSync(file)).toBe(true)
    const removed = await photos.deletePropertyPhotoAction(one.id)
    expect(removed.ok && removed.data.map((photo) => photo.id)).toEqual([two.id])
    expect(existsSync(file)).toBe(false)

    const [last] = await db.select().from(schema.propertyPhotos).where(eq(schema.propertyPhotos.id, two.id))
    as('managerA')
    expect((await actions.deletePropertyAction(propertyId)).ok).toBe(true)
    expect(existsSync(path.join(storageDir, last.storageKey))).toBe(false)
  })

  it('stores the database’s own timestamps in UTC, whatever the server’s time zone', async () => {
    const before = Date.now()
    const leadId = await leadOf('agentA1')
    const created = (await leadRow(leadId)).createdAt.getTime()
    // created_at comes from MySQL's CURRENT_TIMESTAMP default, not from the app.
    expect(Math.abs(created - before)).toBeLessThan(60_000)
  })

  it('measures first contact from the first call, not from notes', async () => {
    const leadId = await leadOf('agentA1', 'New')
    as('agentA1')
    expect((await actions.saveActivityAction(leadId, 'note', 'Internal note')).ok).toBe(true)
    let [lead] = await data.scopedLeads(people.agentA1, eq(schema.leads.id, leadId))
    expect(lead.firstContactISO).toBeNull()
    expect((await actions.saveActivityAction(leadId, 'call', 'Discussed 2BR options')).ok).toBe(true)
    ;[lead] = await data.scopedLeads(people.agentA1, eq(schema.leads.id, leadId))
    expect(lead.firstContactISO).not.toBeNull()
  })
})
