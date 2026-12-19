'use server'

// Server Actions for deals, commissions and client payment schedules.

import { and, eq, ne, sum } from 'drizzle-orm'
import { db } from '@/db'
import {
  bookingPayments,
  commissionPayouts,
  DEAL_STAGES,
  DEAL_TYPES,
  deals,
  leads,
  PAYMENT_METHODS,
  properties,
  users,
} from '@/db/schema'
import { dealScope, isAdminOrManager, userScope } from '@/lib/access'
import {
  fail,
  findLeadInScope,
  NOT_AVAILABLE,
  SESSION_EXPIRED,
  throttle,
  type ActionResult,
} from '@/lib/action-helpers'
import { getCurrentAppUser } from '@/lib/app-auth'
import { audit, diff } from '@/lib/audit'
import { loadDeals, scopedLeads } from '@/lib/crm-data'
import type { DealItem, PropertyStatus } from '@/lib/crm-types'
import { commissionFor, DEFAULT_AGENT_SHARE_PCT, DEFAULT_COMMISSION_PCT } from '@/lib/deals'
import { cleanText, isUuid, oneOf, optionalDate } from '@/lib/lead-validation'
import { logError } from '@/lib/log'
import type { Lead } from '@/data/mockData'

export type DealInput = {
  id?: string
  leadId: Lead['id']
  propertyId?: string | null
  title: string
  dealType: string
  stage?: string
  priceAED: number
  /** Managers and admins only; agents' deals use the defaults. */
  commissionPct?: number | null
  agentSharePct?: number | null
  commissionReceivedAED?: number | null
  agentId?: string | null
  paymentMethod?: string | null
  cashAmountAED?: number | null
  amlReportRef?: string
  expectedCloseAt?: string | null
  cancelReason?: string
  notes?: string
}

export type DealSaved = {
  deal: DealItem
  /** The lead, when saving the deal moved its stage. */
  lead: Lead | null
  /** The property's new status, when the deal changed it. */
  property: { id: string; status: PropertyStatus } | null
}

const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const percent = (value: unknown) => {
  const n = number(value)
  return n !== null && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : null
}
const money = (value: unknown) => {
  const n = number(value)
  return n !== null && n >= 0 && n < 1e12 ? Math.round(n * 100) / 100 : null
}

/**
 * Keeps a lead's stage in step with its deals: a lead with a live (not cancelled)
 * deal is Won; a Won lead whose deals were all cancelled or deleted goes back to
 * Negotiation. Returns the lead as the screens show it when its stage changed.
 */
async function syncLeadStage(
  user: Parameters<typeof scopedLeads>[0],
  lead: { id: string; name: string; stage: string; teamId: string },
): Promise<Lead | null> {
  const [live] = await db
    .select({ id: deals.id })
    .from(deals)
    .where(and(eq(deals.leadId, lead.id), ne(deals.stage, 'cancelled')))
    .limit(1)
  const next = live ? 'won' : lead.stage === 'won' ? 'negotiation' : null
  if (!next || next === lead.stage) return null
  await db.update(leads).set({ stage: next, lostReason: null }).where(eq(leads.id, lead.id))
  await audit({
    actor: user,
    action: 'lead.update',
    entityType: 'lead',
    entityId: lead.id,
    teamId: lead.teamId,
    summary: next === 'won' ? `Converted ${lead.name} to a deal (won)` : `Updated ${lead.name} (stage)`,
    changes: { stage: [lead.stage, next] },
  })
  const [fresh] = await scopedLeads(user, eq(leads.id, lead.id))
  return fresh ?? null
}

export async function saveDealAction(input: DealInput): Promise<ActionResult<DealSaved>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited

  const title = cleanText(input.title, 200)
  const dealType = cleanText(input.dealType, 20)
  const stage = cleanText(input.stage, 20) || 'reserved'
  const price = money(input.priceAED)
  const paymentMethod = input.paymentMethod ? cleanText(input.paymentMethod, 20) : null
  const cash = input.cashAmountAED === null || input.cashAmountAED === undefined ? null : money(input.cashAmountAED)
  const expectedCloseAt = optionalDate(input.expectedCloseAt)
  const cancelReason = cleanText(input.cancelReason, 200)
  if (!title) return fail('Enter a title for the deal, e.g. the unit.')
  if (!oneOf(DEAL_TYPES, dealType)) return fail('Choose off-plan, secondary or rental.')
  if (!oneOf(DEAL_STAGES, stage)) return fail('Choose a valid stage.')
  if (!price) return fail(dealType === 'rental' ? 'Enter the annual rent in AED.' : 'Enter the price in AED.')
  if (paymentMethod !== null && !oneOf(PAYMENT_METHODS, paymentMethod)) return fail('Choose a valid payment method.')
  if (input.cashAmountAED !== null && input.cashAmountAED !== undefined && cash === null) {
    return fail('Enter the cash amount in AED.')
  }
  if (cash !== null && cash > price) return fail('The cash amount is more than the price.')
  if (expectedCloseAt === 'invalid') return fail('Choose a valid expected closing date.')
  if (stage === 'cancelled' && !cancelReason) return fail('Say why the deal was cancelled.')

  try {
    let existing: typeof deals.$inferSelect | undefined
    if (input.id) {
      if (!isUuid(input.id)) return fail('This deal could not be found.')
      ;[existing] = await db.select().from(deals).where(and(eq(deals.id, input.id), dealScope(user))).limit(1)
      if (!existing) return fail('This deal could not be found.')
    }
    const lead = await findLeadInScope(user, existing?.leadId ?? input.leadId)
    if (!lead) return fail(NOT_AVAILABLE)

    let property: typeof properties.$inferSelect | undefined
    if (input.propertyId) {
      if (!isUuid(input.propertyId)) return fail('This property could not be found.')
      ;[property] = await db.select().from(properties).where(eq(properties.id, input.propertyId)).limit(1)
      if (!property) return fail('This property could not be found.')
    }

    // Commission terms are for managers and admins; agents get the defaults.
    const manages = isAdminOrManager(user)
    const commissionPct =
      (manages ? percent(input.commissionPct) : null) ?? existing?.commissionPct ?? DEFAULT_COMMISSION_PCT[dealType]
    const agentSharePct =
      (manages ? percent(input.agentSharePct) : null) ?? existing?.agentSharePct ?? DEFAULT_AGENT_SHARE_PCT
    const commissionAED = commissionFor(price, commissionPct)
    const received = (manages ? money(input.commissionReceivedAED) : null) ?? existing?.commissionReceivedAED ?? 0
    if (received > commissionAED) return fail('The commission received is more than the commission.')
    if (manages && input.commissionPct !== null && input.commissionPct !== undefined && percent(input.commissionPct) === null) {
      return fail('Commission must be between 0 and 100%.')
    }
    if (manages && input.agentSharePct !== null && input.agentSharePct !== undefined && percent(input.agentSharePct) === null) {
      return fail('The agent’s share must be between 0 and 100%.')
    }

    let agentId = existing?.agentId ?? lead.assignedAgentId ?? user.id
    if (manages && input.agentId && input.agentId !== agentId) {
      if (!isUuid(input.agentId)) return fail('Choose an active member of staff.')
      const [agent] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, input.agentId), eq(users.active, true), userScope(user)))
        .limit(1)
      if (!agent) return fail('Choose an active member of staff.')
      agentId = agent.id
    }

    const closing = stage === 'completed' || stage === 'cancelled'
    const values = {
      title,
      dealType,
      stage,
      priceAED: price,
      commissionPct,
      commissionAED,
      agentSharePct,
      commissionReceivedAED: received,
      paymentMethod,
      cashAmountAED: cash,
      amlReportRef: cleanText(input.amlReportRef, 60) || null,
      propertyId: property?.id ?? null,
      agentId,
      expectedCloseAt: expectedCloseAt || null,
      closedAt: closing ? (existing?.stage === stage && existing.closedAt ? existing.closedAt : new Date()) : null,
      cancelReason: stage === 'cancelled' ? cancelReason : null,
      notes: cleanText(input.notes, 3000) || null,
    }

    const id = existing?.id ?? crypto.randomUUID()
    if (existing) {
      await db.update(deals).set(values).where(eq(deals.id, id))
      const changes = diff(existing, values, [
        'stage',
        'priceAED',
        'commissionPct',
        'agentSharePct',
        'commissionReceivedAED',
        'agentId',
        'paymentMethod',
        'amlReportRef',
      ])
      if (Object.keys(changes).length) {
        await audit({
          actor: user,
          action: 'deal.update',
          entityType: 'deal',
          entityId: id,
          teamId: lead.teamId,
          summary: `Updated deal ${title} for ${lead.name} (${Object.keys(changes).join(', ')})`,
          changes,
        })
      }
    } else {
      await db.insert(deals).values({ id, ...values, leadId: lead.id, teamId: lead.teamId, createdById: user.id })
      await audit({
        actor: user,
        action: 'deal.create',
        entityType: 'deal',
        entityId: id,
        teamId: lead.teamId,
        summary: `Created ${dealType} deal ${title} for ${lead.name}`,
      })
    }

    // Converting a lead into a deal wins it; cancelling its last deal reopens it.
    const freshLead = await syncLeadStage(user, lead)

    // And the property's availability.
    let propertyChange: DealSaved['property'] = null
    if (property) {
      const nextStatus: PropertyStatus | null =
        stage === 'completed'
          ? dealType === 'rental'
            ? 'off-market'
            : 'sold'
          : stage === 'cancelled'
            ? property.status === 'reserved'
              ? 'available'
              : null
            : property.status === 'available'
              ? 'reserved'
              : null
      if (nextStatus && nextStatus !== property.status) {
        await db.update(properties).set({ status: nextStatus }).where(eq(properties.id, property.id))
        await audit({
          actor: user,
          action: 'property.update',
          entityType: 'property',
          entityId: property.id,
          summary: `Property ${property.title} marked ${nextStatus} (deal ${title})`,
          changes: { status: [property.status, nextStatus] },
        })
        propertyChange = { id: property.id, status: nextStatus }
      }
    }

    const [deal] = await loadDeals(user, eq(deals.id, id))
    if (!deal) return fail('The deal was saved but is now run by someone outside your view.')
    return { ok: true, data: { deal, lead: freshLead ?? null, property: propertyChange } }
  } catch (error) {
    logError('saveDealAction', error, { userId: user.id })
    return fail('The deal could not be saved.')
  }
}

export async function deleteDealAction(dealId: string): Promise<ActionResult<{ lead: Lead | null }>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isAdminOrManager(user)) return fail('Only managers and administrators can delete deals.')
  if (!isUuid(dealId)) return fail('This deal could not be found.')
  try {
    const [deal] = await db.select().from(deals).where(and(eq(deals.id, dealId), dealScope(user))).limit(1)
    if (!deal) return fail('This deal could not be found.')
    const [paidOut] = await db.select({ id: commissionPayouts.id }).from(commissionPayouts).where(eq(commissionPayouts.dealId, deal.id)).limit(1)
    if (paidOut) return fail('Commission has been paid to the agent on this deal, so it is kept. Cancel the deal instead.')
    await db.delete(deals).where(eq(deals.id, deal.id))
    await audit({
      actor: user,
      action: 'deal.delete',
      entityType: 'deal',
      entityId: deal.id,
      teamId: deal.teamId,
      summary: `Deleted deal ${deal.title}`,
    })
    const lead = await findLeadInScope(user, deal.leadId)
    return { ok: true, data: { lead: lead ? await syncLeadStage(user, lead) : null } }
  } catch (error) {
    logError('deleteDealAction', error, { userId: user.id })
    return fail('The deal could not be deleted.')
  }
}

export type DealPaymentInput = {
  id?: string
  label: string
  amountAED: number
  dueAt?: string | null
  status?: string
  reference?: string
}

/** Adds or updates a client payment in a deal's schedule; returns the deal. */
export async function saveDealPaymentAction(dealId: string, input: DealPaymentInput): Promise<ActionResult<DealItem>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  const label = cleanText(input.label, 200)
  const amount = money(input.amountAED)
  const dueAt = optionalDate(input.dueAt)
  const status = cleanText(input.status, 20) || 'pending'
  if (!label) return fail('Say what the payment is for, e.g. "Booking deposit 10%".')
  if (!amount) return fail('Enter the amount in AED.')
  if (dueAt === 'invalid') return fail('Choose a valid due date.')
  if (status !== 'pending' && status !== 'received') return fail('Choose pending or received.')
  if (!isUuid(dealId)) return fail('This deal could not be found.')
  try {
    const [deal] = await db.select().from(deals).where(and(eq(deals.id, dealId), dealScope(user))).limit(1)
    if (!deal) return fail('This deal could not be found.')
    const values = {
      deal: label,
      amount,
      dueAt: dueAt || null,
      status,
      reference: cleanText(input.reference, 80),
    } as const
    if (input.id) {
      if (!isUuid(input.id)) return fail('This payment could not be found.')
      const [payment] = await db
        .select()
        .from(bookingPayments)
        .where(and(eq(bookingPayments.id, input.id), eq(bookingPayments.dealId, deal.id)))
        .limit(1)
      if (!payment) return fail('This payment could not be found.')
      await db
        .update(bookingPayments)
        .set({
          ...values,
          receivedAt: status === 'received' ? (payment.receivedAt ?? new Date()) : null,
        })
        .where(eq(bookingPayments.id, payment.id))
      if (payment.status !== status) {
        await audit({
          actor: user,
          action: 'deal.payment',
          entityType: 'deal',
          entityId: deal.id,
          teamId: deal.teamId,
          summary: `Payment "${label}" on ${deal.title} marked ${status}`,
          changes: { status: [payment.status, status] },
        })
      }
    } else {
      await db.insert(bookingPayments).values({
        ...values,
        dealId: deal.id,
        leadId: deal.leadId,
        teamId: deal.teamId,
        currency: 'AED',
        receivedAt: status === 'received' ? new Date() : null,
      })
      await audit({
        actor: user,
        action: 'deal.payment',
        entityType: 'deal',
        entityId: deal.id,
        teamId: deal.teamId,
        summary: `Added payment "${label}" (AED ${amount.toLocaleString('en-US')}) to ${deal.title}`,
      })
    }
    const [fresh] = await loadDeals(user, eq(deals.id, deal.id))
    return { ok: true, data: fresh }
  } catch (error) {
    logError('saveDealPaymentAction', error, { userId: user.id })
    return fail('The payment could not be saved.')
  }
}

export async function deleteDealPaymentAction(dealId: string, paymentId: string): Promise<ActionResult<DealItem>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isUuid(dealId) || !isUuid(paymentId)) return fail('This payment could not be found.')
  try {
    const [deal] = await db.select().from(deals).where(and(eq(deals.id, dealId), dealScope(user))).limit(1)
    if (!deal) return fail('This deal could not be found.')
    const [payment] = await db
      .select()
      .from(bookingPayments)
      .where(and(eq(bookingPayments.id, paymentId), eq(bookingPayments.dealId, deal.id)))
      .limit(1)
    if (!payment) return fail('This payment could not be found.')
    await db.delete(bookingPayments).where(eq(bookingPayments.id, payment.id))
    await audit({
      actor: user,
      action: 'deal.payment',
      entityType: 'deal',
      entityId: deal.id,
      teamId: deal.teamId,
      summary: `Removed payment "${payment.deal}" from ${deal.title}`,
    })
    const [fresh] = await loadDeals(user, eq(deals.id, deal.id))
    return { ok: true, data: fresh }
  } catch (error) {
    logError('deleteDealPaymentAction', error, { userId: user.id })
    return fail('The payment could not be removed.')
  }
}

export type PayoutInput = { amountAED: number; paidAt?: string | null; reference?: string }

const round2 = (value: number) => Math.round(value * 100) / 100

/** Records commission paid to the deal's agent (managers for their team, the admin anyone's). */
export async function recordPayoutAction(dealId: string, input: PayoutInput): Promise<ActionResult<DealItem>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isAdminOrManager(user)) return fail('Only managers and administrators can record payouts.')
  if (!isUuid(dealId)) return fail('This deal could not be found.')
  const amount = money(input?.amountAED)
  if (!amount) return fail('Enter the amount paid in AED.')
  const paidAt = optionalDate(input?.paidAt) ?? new Date()
  if (paidAt === 'invalid') return fail('Choose a valid payment date.')
  if (paidAt.getTime() > Date.now() + 60 * 60 * 1000) return fail('The payment date cannot be in the future.')
  try {
    const [deal] = await db.select().from(deals).where(and(eq(deals.id, dealId), dealScope(user))).limit(1)
    if (!deal) return fail('This deal could not be found.')
    if (deal.stage === 'cancelled') return fail('This deal was cancelled, so no commission is due.')
    const [{ total }] = await db
      .select({ total: sum(commissionPayouts.amountAED) })
      .from(commissionPayouts)
      .where(eq(commissionPayouts.dealId, deal.id))
    const share = round2((deal.commissionAED * deal.agentSharePct) / 100)
    const left = round2(share - Number(total ?? 0))
    if (amount > left + 0.005) {
      return fail(
        left > 0
          ? `That is more than the agent's share still unpaid (AED ${left.toLocaleString('en-US')}).`
          : "The agent's full share has already been paid.",
      )
    }
    await db.insert(commissionPayouts).values({
      dealId: deal.id,
      agentId: deal.agentId,
      teamId: deal.teamId,
      amountAED: amount,
      paidAt,
      reference: cleanText(input?.reference, 80) || null,
      createdById: user.id,
    })
    await audit({
      actor: user,
      action: 'deal.payout',
      entityType: 'deal',
      entityId: deal.id,
      teamId: deal.teamId,
      summary: `Recorded agent payout of AED ${amount.toLocaleString('en-US')} on ${deal.title}`,
    })
    const [fresh] = await loadDeals(user, eq(deals.id, deal.id))
    return { ok: true, data: fresh }
  } catch (error) {
    logError('recordPayoutAction', error, { userId: user.id })
    return fail('The payout could not be saved.')
  }
}

/** Removes a payout recorded by mistake. */
export async function deletePayoutAction(dealId: string, payoutId: string): Promise<ActionResult<DealItem>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isAdminOrManager(user)) return fail('Only managers and administrators can change payouts.')
  if (!isUuid(dealId) || !isUuid(payoutId)) return fail('This payout could not be found.')
  try {
    const [deal] = await db.select().from(deals).where(and(eq(deals.id, dealId), dealScope(user))).limit(1)
    if (!deal) return fail('This deal could not be found.')
    const [payout] = await db
      .select()
      .from(commissionPayouts)
      .where(and(eq(commissionPayouts.id, payoutId), eq(commissionPayouts.dealId, deal.id)))
      .limit(1)
    if (!payout) return fail('This payout could not be found.')
    await db.delete(commissionPayouts).where(eq(commissionPayouts.id, payout.id))
    await audit({
      actor: user,
      action: 'deal.payout_delete',
      entityType: 'deal',
      entityId: deal.id,
      teamId: deal.teamId,
      summary: `Removed agent payout of AED ${payout.amountAED.toLocaleString('en-US')} from ${deal.title}`,
    })
    const [fresh] = await loadDeals(user, eq(deals.id, deal.id))
    return { ok: true, data: fresh }
  } catch (error) {
    logError('deletePayoutAction', error, { userId: user.id })
    return fail('The payout could not be removed.')
  }
}
