'use server'

// Server Actions for sending WhatsApp messages from the CRM (WhatsApp Business
// Platform) and reading a lead's WhatsApp conversation. Replies arrive through
// /api/whatsapp/webhook.

import { and, count, desc, eq, gte, isNotNull, max } from 'drizzle-orm'
import { alias } from 'drizzle-orm/mysql-core'
import { db } from '@/db'
import { activities, users, whatsappMessages } from '@/db/schema'
import { fail, findLeadInScope, NOT_AVAILABLE, SESSION_EXPIRED, throttle, type ActionResult } from '@/lib/action-helpers'
import { getCurrentAppUser } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import type { LeadActivity } from '@/lib/crm-types'
import { cleanText } from '@/lib/lead-validation'
import { logError } from '@/lib/log'
import { rateLimit } from '@/lib/rate-limit'
import { applyStageEvent } from '@/lib/stage-automation'
import type { LeadAutomation } from '@/lib/stage-rules'
import { openingTemplate, sendOpeningTemplate, sendText, whatsappConfigured } from '@/lib/whatsapp'
import {
  MAX_MESSAGE_LENGTH,
  toWhatsAppNumber,
  windowOpen,
  type WhatsAppMessageItem,
  type WhatsAppThread,
} from '@/lib/whatsapp-format'

const messageAuthor = alias(users, 'wa_author')
const THREAD_LENGTH = 50

async function threadFor(leadId: string): Promise<WhatsAppThread> {
  const enabled = whatsappConfigured()
  if (!enabled) return { enabled, windowOpen: false, openingTemplate: null, messages: [] }
  const [rows, [last]] = await Promise.all([
    db
      .select({ message: whatsappMessages, author: messageAuthor.name })
      .from(whatsappMessages)
      .leftJoin(messageAuthor, eq(whatsappMessages.authorId, messageAuthor.id))
      .where(eq(whatsappMessages.leadId, leadId))
      .orderBy(desc(whatsappMessages.createdAt))
      .limit(THREAD_LENGTH),
    db
      .select({ at: max(whatsappMessages.createdAt) })
      .from(whatsappMessages)
      .where(and(eq(whatsappMessages.leadId, leadId), eq(whatsappMessages.direction, 'in'))),
  ])
  const messages: WhatsAppMessageItem[] = rows.reverse().map(({ message, author }) => ({
    id: message.id,
    direction: message.direction,
    body: message.body,
    status: message.status,
    error: message.error ?? '',
    at: message.createdAt.toISOString(),
    author: message.direction === 'in' ? '' : (author ?? ''),
  }))
  return { enabled, windowOpen: windowOpen(last?.at ?? null), openingTemplate: openingTemplate(), messages }
}

/** The WhatsApp conversation with a lead, and whether the CRM can send to them now. */
export async function loadWhatsAppThreadAction(leadId: string): Promise<ActionResult<WhatsAppThread>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  try {
    const lead = await findLeadInScope(user, leadId)
    if (!lead) return fail(NOT_AVAILABLE)
    return { ok: true, data: await threadFor(lead.id) }
  } catch (error) {
    logError('loadWhatsAppThreadAction', error, { userId: user.id })
    return fail('The WhatsApp conversation could not be loaded.')
  }
}

/**
 * Sends a message to the lead's WhatsApp (their WhatsApp number, else their
 * phone). Within 24 hours of the client's last message any text goes; after
 * that WhatsApp only allows the approved opening template.
 */
export async function sendWhatsAppAction(
  leadId: string,
  text: string,
): Promise<ActionResult<{ thread: WhatsAppThread; activity: LeadActivity; automation: LeadAutomation }>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!whatsappConfigured()) return fail('WhatsApp sending isn’t set up yet. Use “Open WhatsApp” instead.')
  // Stops accidental bursts (and WhatsApp's own spam limits) without slowing real use.
  const burst = rateLimit(`whatsapp:${user.id}`, 30, 60_000)
  if (!burst.ok) return fail(`Too many WhatsApp messages. Please wait ${burst.retryAfterSec} seconds.`)
  const message = cleanText(text, MAX_MESSAGE_LENGTH)
  try {
    const lead = await findLeadInScope(user, leadId)
    if (!lead) return fail(NOT_AVAILABLE)
    const to = toWhatsAppNumber(lead.whatsapp || lead.phone)
    if (!to) return fail('This lead’s number isn’t a valid WhatsApp number. Add it with the country code, e.g. +971 50 123 4567.')
    const before = await threadFor(lead.id)
    let body: string
    let result
    if (before.windowOpen) {
      if (!message) return fail('Write a message first.')
      body = message
      result = await sendText(to, message)
    } else if (before.openingTemplate) {
      body = `Opening message (template “${before.openingTemplate}”)`
      result = await sendOpeningTemplate(to, lead.name.split(' ')[0], user.name)
    } else {
      return fail(
        'This client hasn’t written to you on WhatsApp in the last 24 hours, so WhatsApp only allows an approved template. Use “Open WhatsApp” instead, or ask an administrator to set up an opening template.',
      )
    }
    if (!result.ok) return fail(result.error)
    await db.insert(whatsappMessages).values({
      leadId: lead.id,
      teamId: lead.teamId,
      direction: 'out',
      phone: to,
      body,
      waMessageId: result.messageId,
      status: 'sent',
      authorId: user.id,
    })
    const activityId = crypto.randomUUID()
    const occurredAt = new Date()
    await db.insert(activities).values({
      id: activityId,
      summary: `WhatsApp to ${lead.name}`.slice(0, 200),
      type: 'whatsapp',
      notes: `Sent from the CRM: ${body}`,
      occurredAt,
      leadId: lead.id,
      authorId: user.id,
      teamId: lead.teamId,
    })
    await audit({
      actor: user,
      action: 'whatsapp.send',
      entityType: 'lead',
      entityId: lead.id,
      teamId: lead.teamId,
      summary: `Sent a WhatsApp message to ${lead.name}`,
    })
    const automation = await applyStageEvent(lead, { kind: 'contact', twoWay: false, reason: 'WhatsApp sent' }, user, {
      at: occurredAt,
    })
    return {
      ok: true,
      data: {
        thread: await threadFor(lead.id),
        activity: {
          id: activityId,
          type: 'whatsapp',
          notes: `Sent from the CRM: ${body}`,
          occurredAt: occurredAt.toISOString(),
          author: user.name,
        },
        automation,
      },
    }
  } catch (error) {
    logError('sendWhatsAppAction', error, { userId: user.id })
    return fail('The WhatsApp message could not be sent. Please try again.')
  }
}

export type WhatsAppSetup = {
  connected: boolean
  /** Which settings are missing (names only, never values). */
  missing: string[]
  openingTemplate: string | null
  /** Messages sent and replies received in the last 7 days. */
  sentThisWeek: number
  repliesThisWeek: number
  /** Replies from numbers that match no lead (last 7 days). */
  unmatchedThisWeek: number
}

/** Admins: whether WhatsApp sending is connected, without revealing any secret. */
export async function whatsappSetupAction(): Promise<ActionResult<WhatsAppSetup>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (user.role !== 'admin') return fail('Only administrators can see the WhatsApp connection.')
  const missing = ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN'].filter(
    (name) => !process.env[name],
  )
  try {
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
    const rows = await db
      .select({ direction: whatsappMessages.direction, matched: isNotNull(whatsappMessages.leadId), total: count() })
      .from(whatsappMessages)
      .where(gte(whatsappMessages.createdAt, since))
      .groupBy(whatsappMessages.direction, isNotNull(whatsappMessages.leadId))
    const sum = (test: (row: (typeof rows)[number]) => boolean) =>
      rows.filter(test).reduce((total, row) => total + Number(row.total), 0)
    return {
      ok: true,
      data: {
        connected: missing.length === 0,
        missing,
        openingTemplate: openingTemplate(),
        sentThisWeek: sum((row) => row.direction === 'out'),
        repliesThisWeek: sum((row) => row.direction === 'in' && Boolean(Number(row.matched))),
        unmatchedThisWeek: sum((row) => row.direction === 'in' && !Number(row.matched)),
      },
    }
  } catch (error) {
    logError('whatsappSetupAction', error, { userId: user.id })
    return fail('The WhatsApp connection could not be checked.')
  }
}
