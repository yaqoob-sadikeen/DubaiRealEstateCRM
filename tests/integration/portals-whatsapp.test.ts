// Integration tests for the Property Finder / Bayut feed, WhatsApp sending and
// the WhatsApp webhook, against the real MySQL test database.

import { createHmac, randomUUID } from 'crypto'
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DbUser } from '@/db/schema'

const TEST_URL = process.env.TEST_DATABASE_URL
const testDbName = TEST_URL ? decodeURIComponent(new URL(TEST_URL).pathname.slice(1)) : ''
const enabled = Boolean(TEST_URL && testDbName.endsWith('_test'))
if (enabled) process.env.DATABASE_URL = TEST_URL
process.env.STORAGE_DIR = mkdtempSync(path.join(tmpdir(), 'svish-portals-'))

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

describe.skipIf(!enabled)('portal feed and WhatsApp with a real database', () => {
  let db: Db
  let schema: Schema
  let actions: typeof import('@/app/(frontend)/actions')
  let portals: typeof import('@/app/(frontend)/portal-actions')
  let whatsapp: typeof import('@/app/(frontend)/whatsapp-actions')
  let feedRoute: typeof import('@/app/(frontend)/api/portal-feed/[token]/route')
  let photoRoute: typeof import('@/app/(frontend)/api/portal-feed/[token]/photos/[id]/route')
  let webhook: typeof import('@/app/(frontend)/api/whatsapp/webhook/route')
  let wa: typeof import('@/lib/whatsapp')
  let storage: typeof import('@/lib/storage')
  const people = {} as Record<'admin' | 'manager' | 'agent' | 'otherAgent', DbUser>
  const teamId = randomUUID()
  const as = (who: keyof typeof people) => {
    session.user = people[who]
  }

  beforeAll(async () => {
    ;({ db } = await import('@/db'))
    schema = await import('@/db/schema')
    actions = await import('@/app/(frontend)/actions')
    portals = await import('@/app/(frontend)/portal-actions')
    whatsapp = await import('@/app/(frontend)/whatsapp-actions')
    feedRoute = await import('@/app/(frontend)/api/portal-feed/[token]/route')
    photoRoute = await import('@/app/(frontend)/api/portal-feed/[token]/photos/[id]/route')
    webhook = await import('@/app/(frontend)/api/whatsapp/webhook/route')
    wa = await import('@/lib/whatsapp')
    storage = await import('@/lib/storage')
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
      'whatsapp_messages',
      'portal_feeds',
      'property_photos',
      'properties',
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
      ['otherAgent', 'agent'],
    ] as const) {
      const id = randomUUID()
      await db.insert(schema.users).values({ id, email: `${key}@example.test`, name: `Person ${key}`, role, teamId, active: true, languages: [] })
      people[key] = (await db.select().from(schema.users).where(eq(schema.users.id, id)))[0]
    }
  })

  afterEach(() => {
    wa.setWhatsAppFetchForTests(null)
    for (const key of [...Object.keys(WA_ENV), 'WHATSAPP_OPENING_TEMPLATE']) delete process.env[key]
  })

  const propertyInput = (over: Record<string, unknown> = {}) => ({
    title: 'Marina Vista 2BR',
    area: 'Dubai Marina',
    priceAED: 2_480_000,
    bedrooms: 2,
    permitNumber: '7123456789',
    ...over,
  })

  it('lets only managers and admins list properties on the portals, with a permit', async () => {
    as('agent')
    const byAgent = await actions.savePropertyAction(propertyInput({ publishPropertyFinder: true }))
    expect(byAgent.ok && byAgent.data.publishPropertyFinder).toBe(false)

    as('manager')
    const noPermit = await actions.savePropertyAction(propertyInput({ permitNumber: '', publishBayut: true }))
    expect(noPermit).toMatchObject({ ok: false, error: expect.stringContaining('permit number') })
    const listed = await actions.savePropertyAction(propertyInput({ publishPropertyFinder: true }))
    expect(listed.ok && listed.data.publishPropertyFinder).toBe(true)

    // The agent who added it can edit it, but their save keeps the manager's portal choice.
    as('agent')
    if (!byAgent.ok || !listed.ok) throw new Error('setup')
    const own = await actions.savePropertyAction({ ...propertyInput({ title: 'Renamed' }), id: byAgent.data.id })
    expect(own.ok && own.data.publishPropertyFinder).toBe(false)
  })

  it('serves each portal its own listings and photos through a secret link', async () => {
    as('manager')
    const saved = async (over: Record<string, unknown>) => {
      const result = await actions.savePropertyAction(propertyInput(over))
      if (!result.ok) throw new Error(result.error)
      return result.data
    }
    const pf = await saved({ title: 'PF listing', publishPropertyFinder: true })
    const bayut = await saved({ title: 'Bayut listing', publishBayut: true })
    const reserved = await saved({ title: 'Reserved listing', publishPropertyFinder: true, status: 'reserved' })
    // A photo on the listed property and one on the reserved property.
    const photo = async (propertyId: string) => {
      const id = randomUUID()
      await storage.saveFile(`property-photos/${id}`, Buffer.from('fake-jpeg'))
      await db.insert(schema.propertyPhotos).values({ id, propertyId, storageKey: `property-photos/${id}`, mimeType: 'image/jpeg', fileSize: 9 })
      return id
    }
    const listedPhoto = await photo(pf.id)
    const hiddenPhoto = await photo(reserved.id)

    expect(await portals.createPortalFeedAction('property-finder')).toMatchObject({ ok: false })
    as('admin')
    const created = await portals.createPortalFeedAction('property-finder')
    if (!created.ok) throw new Error(created.error)
    const token = created.data.token
    expect(token).toMatch(/^pf_/)
    const stored = await db.select().from(schema.portalFeeds)
    expect(stored).toHaveLength(1)
    expect(stored[0].tokenHash).not.toContain(token)

    const get = (t: string) => feedRoute.GET(new Request(`http://crm.test/api/portal-feed/${t}`), { params: Promise.resolve({ token: t }) })
    const response = await get(token)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/xml')
    const xml = await response.text()
    expect(xml).toContain('listing_count="1"')
    expect(xml).toContain('PF listing')
    expect(xml).not.toContain('Bayut listing')
    expect(xml).not.toContain('Reserved listing')
    expect(xml).toContain(`http://crm.test/api/portal-feed/${token}/photos/${listedPhoto}`)

    const photoGet = (t: string, id: string) =>
      photoRoute.GET(new Request(`http://crm.test/x`), { params: Promise.resolve({ token: t, id }) })
    const served = await photoGet(token, listedPhoto)
    expect(served.status).toBe(200)
    expect(await served.text()).toBe('fake-jpeg')
    expect((await photoGet(token, hiddenPhoto)).status).toBe(404)

    const status = await portals.listPortalFeedsAction()
    if (!status.ok) throw new Error(status.error)
    const pfStatus = status.data.find((item) => item.portal === 'property-finder')!
    expect(pfStatus.lastReadAt).not.toBeNull()
    expect(pfStatus.listed.map((item) => item.title)).toEqual(['PF listing'])
    expect(pfStatus.waiting).toEqual([expect.objectContaining({ title: 'Reserved listing', reason: 'Only available properties are listed' })])
    expect(status.data.find((item) => item.portal === 'bayut')!.listed.map((item) => item.title)).toEqual(['Bayut listing'])

    // A new link replaces the old one; turning it off stops it.
    const replaced = await portals.createPortalFeedAction('property-finder')
    if (!replaced.ok) throw new Error(replaced.error)
    expect((await get(token)).status).toBe(404)
    expect((await get(replaced.data.token)).status).toBe(200)
    await portals.revokePortalFeedAction('property-finder')
    expect((await get(replaced.data.token)).status).toBe(404)
    expect((await get('pf_nonsense')).status).toBe(404)
    expect(bayut.publishBayut).toBe(true)
  })

  const addLead = async (over: Record<string, unknown> = {}) => {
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

  const signedPost = (body: unknown, secret = WA_ENV.WHATSAPP_APP_SECRET) => {
    const raw = JSON.stringify(body)
    return webhook.POST(
      new Request('http://crm.test/api/whatsapp/webhook', {
        method: 'POST',
        body: raw,
        headers: { 'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}` },
      }),
    )
  }
  const change = (value: Record<string, unknown>) => ({
    object: 'whatsapp_business_account',
    entry: [{ id: 'WABA', changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'PN1' }, ...value } }] }],
  })

  it('sends from the CRM, records replies and delivery, and respects the 24-hour rule', async () => {
    const leadId = await addLead()
    as('agent')
    // Not set up: the composer falls back to opening WhatsApp.
    expect(await whatsapp.loadWhatsAppThreadAction(leadId)).toMatchObject({ ok: true, data: { enabled: false } })
    expect(await whatsapp.sendWhatsAppAction(leadId, 'Hi')).toMatchObject({ ok: false })
    expect((await webhook.POST(new Request('http://crm.test/api/whatsapp/webhook', { method: 'POST', body: '{}' }))).status).toBe(404)

    Object.assign(process.env, WA_ENV)
    const sent: Array<Record<string, unknown>> = []
    wa.setWhatsAppFetchForTests((async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)))
      return new Response(JSON.stringify({ messages: [{ id: `wamid.out${sent.length}` }] }), { status: 200 })
    }) as unknown as typeof fetch)

    // Meta's one-time webhook check.
    const verify = (token: string) =>
      webhook.GET(new Request(`http://crm.test/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=12345`))
    expect(await (await verify('test-verify-token')).text()).toBe('12345')
    expect((await verify('wrong')).status).toBe(403)

    // No reply yet and no opening template: free text is not allowed.
    const closed = await whatsapp.sendWhatsAppAction(leadId, 'Hello')
    expect(closed).toMatchObject({ ok: false, error: expect.stringContaining('24 hours') })
    expect(sent).toHaveLength(0)

    // With a template, the opening message goes out.
    process.env.WHATSAPP_OPENING_TEMPLATE = 'svish_intro'
    const opened = await whatsapp.sendWhatsAppAction(leadId, 'ignored')
    if (!opened.ok) throw new Error(opened.error)
    expect(sent[0]).toMatchObject({ to: '971501234567', type: 'template', template: { name: 'svish_intro' } })
    expect(opened.data.thread.messages).toEqual([expect.objectContaining({ direction: 'out', status: 'sent', author: 'Person agent' })])

    // Unsigned or wrongly signed calls are refused.
    expect((await signedPost(change({}), 'wrong-secret')).status).toBe(401)

    // The client replies (from the international form of the local number).
    const reply = change({
      contacts: [{ profile: { name: 'Priya' }, wa_id: '971501234567' }],
      messages: [{ from: '971501234567', id: 'wamid.in1', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'Yes please, Saturday?' } }],
      statuses: [{ id: 'wamid.out1', status: 'read', timestamp: String(Math.floor(Date.now() / 1000)) }],
    })
    expect((await signedPost(reply)).status).toBe(200)
    // WhatsApp sometimes repeats a call: nothing is doubled.
    expect((await signedPost(reply)).status).toBe(200)
    const timeline = await db.select().from(schema.activities).where(eq(schema.activities.leadId, leadId))
    expect(timeline.filter((item) => item.summary === 'WhatsApp from Priya Sharma').map((item) => item.notes)).toEqual(['Reply: Yes please, Saturday?'])
    expect(timeline.some((item) => item.summary === 'WhatsApp to Priya Sharma' && item.authorId === people.agent.id)).toBe(true)

    // Now the window is open: free text goes out, and the thread shows both sides.
    const thread = await whatsapp.loadWhatsAppThreadAction(leadId)
    expect(thread).toMatchObject({ ok: true, data: { enabled: true, windowOpen: true } })
    const freeText = await whatsapp.sendWhatsAppAction(leadId, 'Saturday 11am works. See you!')
    if (!freeText.ok) throw new Error(freeText.error)
    expect(sent[1]).toMatchObject({ type: 'text', text: { body: 'Saturday 11am works. See you!' } })
    expect(freeText.data.thread.messages.map((m) => [m.direction, m.status])).toEqual([
      ['out', 'read'],
      ['in', 'received'],
      ['out', 'sent'],
    ])

    // A late "delivered" never replaces "read"; a failure is explained.
    await signedPost(change({ statuses: [{ id: 'wamid.out1', status: 'delivered' }, { id: 'wamid.out2', status: 'failed', errors: [{ title: 'Message undeliverable' }] }] }))
    const rows = await db.select().from(schema.whatsappMessages).where(eq(schema.whatsappMessages.direction, 'out'))
    expect(Object.fromEntries(rows.map((row) => [row.waMessageId, [row.status, row.error]]))).toEqual({
      'wamid.out1': ['read', null],
      'wamid.out2': ['failed', 'Message undeliverable'],
    })

    // Someone else's lead stays private; unknown numbers are kept without a lead.
    as('otherAgent')
    expect(await whatsapp.loadWhatsAppThreadAction(leadId)).toMatchObject({ ok: false })
    expect(await whatsapp.sendWhatsAppAction(leadId, 'Hi')).toMatchObject({ ok: false })
    await signedPost(change({ messages: [{ from: '447700900123', id: 'wamid.in2', type: 'text', text: { body: 'Hello?' } }] }))
    const [unknown] = await db.select().from(schema.whatsappMessages).where(eq(schema.whatsappMessages.waMessageId, 'wamid.in2'))
    expect(unknown).toMatchObject({ leadId: null, direction: 'in', phone: '447700900123' })

    // The audit log says a message was sent, never what it said.
    const auditRows = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'whatsapp.send'))
    expect(auditRows).toHaveLength(2)
    expect(auditRows.every((row) => !row.summary.includes('Saturday'))).toBe(true)

    as('admin')
    const setup = await whatsapp.whatsappSetupAction()
    expect(setup).toMatchObject({ ok: true, data: { connected: true, sentThisWeek: 2, repliesThisWeek: 1, unmatchedThisWeek: 1, missing: [] } })
    as('agent')
    expect(await whatsapp.whatsappSetupAction()).toMatchObject({ ok: false })
  })

  it('matches replies to a lead by their separate WhatsApp number', async () => {
    const leadId = await addLead({ phone: '+44 20 7946 0000', phoneKey: '079460000', whatsapp: '+971 55 765 4321' })
    Object.assign(process.env, WA_ENV)
    await signedPost(change({ messages: [{ from: '971557654321', id: 'wamid.w1', type: 'audio', audio: {} }] }))
    const [row] = await db.select().from(schema.whatsappMessages)
    expect(row).toMatchObject({ leadId, body: '[Voice message]' })
  })
})
