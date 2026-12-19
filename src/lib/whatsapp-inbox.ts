import 'server-only'

// Records what the WhatsApp webhook reports: client replies (matched to their
// lead by phone number and added to the timeline) and delivery updates for
// messages sent from the CRM.

import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import { activities, leads, whatsappMessages } from '@/db/schema'
import { logError } from '@/lib/log'
import { messages as pushMessages } from '@/lib/notifications'
import { phoneKey } from '@/lib/phone'
import { pushLater, sendPush } from '@/lib/push'
import { applyStageEvent } from '@/lib/stage-automation'
import { statusMovesForward, type IncomingMessage, type StatusUpdate } from '@/lib/whatsapp-format'

const isDuplicate = (error: unknown) =>
  (error as { code?: string })?.code === 'ER_DUP_ENTRY' ||
  (error as { cause?: { code?: string } })?.cause?.code === 'ER_DUP_ENTRY'

/** The lead with this phone or WhatsApp number (the most recently updated one if several). */
export async function leadForNumber(number: string) {
  const key = phoneKey(number)
  if (!key) return undefined
  const [lead] = await db
    .select()
    .from(leads)
    .where(
      and(
        isNull(leads.archivedAt),
        or(
          eq(leads.phoneKey, key),
          sql`right(regexp_replace(coalesce(${leads.whatsapp}, ''), '[^0-9]', ''), 9) = ${key}`,
        ),
      ),
    )
    .orderBy(desc(leads.updatedAt))
    .limit(1)
  return lead
}

/** Saves replies; WhatsApp may deliver the same webhook twice, so repeats are ignored. */
export async function recordIncoming(items: IncomingMessage[]) {
  let saved = 0
  for (const item of items) {
    try {
      const lead = await leadForNumber(item.from)
      try {
        await db.insert(whatsappMessages).values({
          leadId: lead?.id ?? null,
          teamId: lead?.teamId ?? null,
          direction: 'in',
          phone: item.from.slice(0, 20),
          body: item.text,
          waMessageId: item.id,
          status: 'received',
          // When it reached the CRM (WhatsApp's own time has whole seconds only,
          // which can put a reply before the message it answers).
        })
      } catch (error) {
        if (isDuplicate(error)) continue
        throw error
      }
      saved++
      if (!lead) continue
      await db.insert(activities).values({
        summary: `WhatsApp from ${lead.name}`.slice(0, 200),
        type: 'whatsapp',
        notes: `Reply: ${item.text}`,
        occurredAt: item.at,
        leadId: lead.id,
        authorId: null,
        teamId: lead.teamId,
      })
      // A reply is a conversation: it can move the lead on and resets unanswered calls.
      await applyStageEvent(lead, { kind: 'contact', twoWay: true, reason: 'client replied on WhatsApp' }, null, {
        at: item.at,
      })
      if (lead.assignedAgentId) {
        const owner = lead.assignedAgentId
        pushLater(() => sendPush([owner], pushMessages.whatsappReply(lead), { kind: 'messages' }))
      }
    } catch (error) {
      logError('whatsapp.incoming', error, { messageId: item.id })
    }
  }
  return saved
}

/** Moves sent messages to delivered / read / failed. */
export async function recordStatuses(items: StatusUpdate[]) {
  if (!items.length) return 0
  const rows = await db
    .select({ id: whatsappMessages.id, waMessageId: whatsappMessages.waMessageId, status: whatsappMessages.status })
    .from(whatsappMessages)
    .where(and(eq(whatsappMessages.direction, 'out'), inArray(whatsappMessages.waMessageId, items.map((item) => item.id))))
  let changed = 0
  for (const item of items) {
    const row = rows.find((candidate) => candidate.waMessageId === item.id)
    if (!row || !statusMovesForward(row.status, item.status)) continue
    await db
      .update(whatsappMessages)
      .set({ status: item.status, error: item.status === 'failed' ? item.error || 'Not delivered' : null })
      .where(eq(whatsappMessages.id, row.id))
    row.status = item.status
    changed++
  }
  return changed
}
