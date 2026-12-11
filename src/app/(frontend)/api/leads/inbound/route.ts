// Inbound leads from portals, website forms or automation tools (Zapier, Make).
//
//   POST /api/leads/inbound
//   Authorization: Bearer svk_...        (create keys under Settings → Lead capture)
//   Content-Type: application/json
//   { "name": "Priya Sharma", "phone": "+971 50 123 4567", "email": "...",
//     "message": "...", "budget": "2.5M", "area": "Dubai Marina",
//     "bedrooms": "2 BR", "listing_reference": "BY-12345" }
//
// New leads go to the key's team (assigned by the team's routing rule) with a
// follow-up due in 15 minutes. A repeat enquiry from a known phone or email is
// added to the existing lead instead of creating a duplicate.

import { and, eq, isNull, or } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { db } from '@/db'
import { activities, integrationKeys, leads, users } from '@/db/schema'
import { pickAgentForTeam } from '@/lib/assignment'
import { audit } from '@/lib/audit'
import { parseAmount } from '@/lib/csv-import'
import { hashKey } from '@/lib/integration-keys'
import { cleanText, validateLead } from '@/lib/lead-validation'
import { logError, logWarn } from '@/lib/log'
import { messages } from '@/lib/notifications'
import { pushLater, sendPush } from '@/lib/push'
import { rateLimit } from '@/lib/rate-limit'

const FOLLOW_UP_MINUTES = 15
const MAX_BODY_BYTES = 50_000

const reply = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status })

/** First non-empty value among several possible field names. */
const pick = (body: Record<string, unknown>, ...names: string[]) => {
  for (const name of names) {
    const value = body[name]
    if (typeof value === 'number') return String(value)
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

export async function POST(request: Request) {
  const header = request.headers.get('authorization') ?? ''
  const key = header.startsWith('Bearer ') ? header.slice(7).trim() : (request.headers.get('x-api-key') ?? '').trim()
  if (!key.startsWith('svk_')) return reply(401, { ok: false, error: 'Missing or invalid API key.' })

  const [integration] = await db
    .select()
    .from(integrationKeys)
    .where(and(eq(integrationKeys.keyHash, hashKey(key)), eq(integrationKeys.active, true)))
    .limit(1)
  if (!integration) {
    logWarn('inboundLead', 'Unknown or revoked key', { keyPrefix: key.slice(0, 10) })
    return reply(401, { ok: false, error: 'Missing or invalid API key.' })
  }
  const limit = rateLimit(`inbound:${integration.id}`, 120, 60_000)
  if (!limit.ok) return reply(429, { ok: false, error: `Too many leads. Retry in ${limit.retryAfterSec}s.` })

  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    return reply(413, { ok: false, error: 'Request too large.' })
  }
  let body: Record<string, unknown>
  try {
    const parsed = await request.json()
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object')
    body = parsed as Record<string, unknown>
  } catch {
    return reply(400, { ok: false, error: 'Send the lead as a JSON object.' })
  }

  const message = cleanText(pick(body, 'message', 'comments', 'enquiry', 'inquiry', 'notes'), 3000)
  const listingRef = cleanText(
    pick(body, 'listing_reference', 'listingReference', 'listingRef', 'property_reference', 'reference', 'ad_id'),
    120,
  )
  const followUp = new Date(Date.now() + FOLLOW_UP_MINUTES * 60_000)
  const values = validateLead({
    name: pick(body, 'name', 'full_name', 'fullName', 'client_name'),
    phone: pick(body, 'phone', 'phone_number', 'phoneNumber', 'mobile', 'whatsapp'),
    email: pick(body, 'email', 'email_address'),
    nationality: pick(body, 'nationality', 'country'),
    area: pick(body, 'area', 'location', 'community'),
    bedrooms: pick(body, 'bedrooms', 'beds'),
    budget: parseAmount(pick(body, 'budget', 'max_budget', 'price')),
    currency: pick(body, 'currency').toUpperCase() || 'AED',
    source: integration.source,
    sourceDetail: listingRef ? `${integration.name} · ${listingRef}` : integration.name,
    stage: 'new',
    purpose: 'investment',
    financing: 'unknown',
    nextFollowUpISO: followUp.toISOString(),
  })
  if (typeof values === 'string') return reply(422, { ok: false, error: values })

  try {
    await db.update(integrationKeys).set({ lastUsedAt: new Date() }).where(eq(integrationKeys.id, integration.id))
    const enquiryNote = `Enquiry via ${integration.name}${listingRef ? ` (${listingRef})` : ''}${message ? `: ${message}` : ''}`

    // Known phone or email → add to that lead instead of creating a duplicate.
    const [existing] = await db
      .select()
      .from(leads)
      .where(
        and(
          isNull(leads.archivedAt),
          or(
            values.phoneKey ? eq(leads.phoneKey, values.phoneKey) : undefined,
            values.email ? eq(leads.email, values.email) : undefined,
          ),
        ),
      )
      .limit(1)
    if (existing) {
      const nextFollowUp =
        existing.nextFollowUp && existing.nextFollowUp < followUp ? existing.nextFollowUp : followUp
      // A lost lead that enquires again is live again; won deals stay won.
      const reopen = existing.stage === 'lost'
      await db
        .update(leads)
        .set({ nextFollowUp, ...(reopen ? { stage: 'new' as const, lostReason: null } : {}) })
        .where(eq(leads.id, existing.id))
      await db.insert(activities).values({
        summary: 'Repeat enquiry',
        type: 'note',
        notes: enquiryNote,
        occurredAt: new Date(),
        leadId: existing.id,
        authorId: null,
        teamId: existing.teamId,
      })
      await audit({
        actor: { name: integration.name },
        action: 'lead.inbound',
        entityType: 'lead',
        entityId: existing.id,
        teamId: existing.teamId,
        summary: `Repeat enquiry from ${existing.name} via ${integration.name}${reopen ? ' (lead reopened)' : ''}`,
      })
      return reply(200, { ok: true, leadId: existing.id, duplicate: true })
    }

    const agent = await pickAgentForTeam(integration.teamId)
    const id = crypto.randomUUID()
    await db.insert(leads).values({ id, ...values, assignedAgentId: agent?.id ?? null, teamId: integration.teamId })
    await db.insert(activities).values({
      summary: 'New enquiry',
      type: 'note',
      notes: enquiryNote,
      occurredAt: new Date(),
      leadId: id,
      authorId: null,
      teamId: integration.teamId,
    })
    await audit({
      actor: { name: integration.name },
      action: 'lead.inbound',
      entityType: 'lead',
      entityId: id,
      teamId: integration.teamId,
      summary: `New lead ${values.name} via ${integration.name}${agent ? `, assigned to ${agent.name}` : ''}`,
    })
    const notice = { id, name: values.name, source: values.source }
    const teamId = integration.teamId
    pushLater(async () => {
      if (agent) return sendPush([agent.id], messages.leadAssigned(notice), { kind: 'assignments' })
      // Nobody took it: tell the team's managers (or the admins when the team has none).
      const managers = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.teamId, teamId), eq(users.role, 'manager'), eq(users.active, true)))
      const admins = managers.length
        ? []
        : await db.select({ id: users.id }).from(users).where(and(eq(users.role, 'admin'), eq(users.active, true)))
      return sendPush(
        [...managers, ...admins].map((person) => person.id),
        messages.leadWaiting(notice),
        { kind: 'assignments' },
      )
    })
    return reply(201, { ok: true, leadId: id, duplicate: false, assignedTo: agent?.name ?? null })
  } catch (error) {
    logError('inboundLead', error, { integrationId: integration.id })
    return reply(500, { ok: false, error: 'The lead could not be saved. Please retry.' })
  }
}
