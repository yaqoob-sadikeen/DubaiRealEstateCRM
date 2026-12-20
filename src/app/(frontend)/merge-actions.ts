'use server'

// Merging a duplicate lead into another (managers and the admin). Everything on
// the duplicate moves to the kept lead: timeline, tasks, documents, properties,
// viewings, deals and payments, WhatsApp messages, and the KYC record when the
// kept lead has none. Empty details are filled from the duplicate. The duplicate
// is archived, never deleted, so nothing is lost.

import { and, eq, isNull, ne } from 'drizzle-orm'
import { db } from '@/db'
import {
  activities,
  bookingPayments,
  crmTasks,
  deals,
  kycRecords,
  leadProperties,
  leads,
  protectedDocuments,
  viewings,
  whatsappMessages,
  leadMentions,
  followUpRuns,
} from '@/db/schema'
import type { Lead, Stage } from '@/data/mockData'
import { fail, findLeadInScope, NOT_AVAILABLE, SESSION_EXPIRED, throttle, type ActionResult } from '@/lib/action-helpers'
import { getCurrentAppUser } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import { scopedLeads } from '@/lib/crm-data'
import { mergedStage, mergeNoteText } from '@/lib/lead-merge'
import { logError } from '@/lib/log'

type LeadRow = typeof leads.$inferSelect
type DbStage = LeadRow['stage']

const toStage = (stage: DbStage) => (stage.charAt(0).toUpperCase() + stage.slice(1)) as Stage
const empty = (value: unknown) => value === null || value === undefined || value === '' || value === 0

/** Details copied from the duplicate when the kept lead has none. */
const FILL = [
  'email',
  'whatsapp',
  'nationality',
  'residence',
  'language',
  'area',
  'bedrooms',
  'sourceDetail',
  'purpose',
  'financing',
  'nextFollowUp',
] as const satisfies readonly (keyof LeadRow)[]

export async function mergeLeadsAction(keepId: string, duplicateId: string): Promise<ActionResult<{ lead: Lead }>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (user.role === 'agent') return fail('Only managers and the admin can merge leads. Ask your manager.')
  if (keepId === duplicateId) return fail('Choose two different leads.')
  try {
    const keep = await findLeadInScope(user, keepId)
    const duplicate = await findLeadInScope(user, duplicateId)
    if (!keep || !duplicate) return fail(NOT_AVAILABLE)

    await db.transaction(async (tx) => {
      const move = { leadId: keep.id }
      const moveWithTeam = { leadId: keep.id, teamId: keep.teamId }
      await tx.update(activities).set(moveWithTeam).where(eq(activities.leadId, duplicate.id))
      await tx.update(crmTasks).set(moveWithTeam).where(eq(crmTasks.leadId, duplicate.id))
      await tx.update(protectedDocuments).set(moveWithTeam).where(eq(protectedDocuments.leadId, duplicate.id))
      await tx.update(viewings).set(moveWithTeam).where(eq(viewings.leadId, duplicate.id))
      await tx.update(deals).set(moveWithTeam).where(eq(deals.leadId, duplicate.id))
      await tx.update(bookingPayments).set(moveWithTeam).where(eq(bookingPayments.leadId, duplicate.id))
      await tx.update(leadProperties).set(move).where(eq(leadProperties.leadId, duplicate.id))
      await tx.update(whatsappMessages).set(moveWithTeam).where(eq(whatsappMessages.leadId, duplicate.id))
      await tx.update(leadMentions).set(move).where(eq(leadMentions.leadId, duplicate.id))
      // Automatic follow-ups: the kept lead keeps its own progress; the duplicate's is dropped.
      await tx.delete(followUpRuns).where(eq(followUpRuns.leadId, duplicate.id))
      // One KYC record per lead: the duplicate's moves only when the kept lead has none
      // (otherwise it stays with the archived duplicate, still on record).
      const [keptKyc] = await tx.select({ id: kycRecords.id }).from(kycRecords).where(eq(kycRecords.leadId, keep.id)).limit(1)
      if (!keptKyc) await tx.update(kycRecords).set(move).where(eq(kycRecords.leadId, duplicate.id))

      const [liveDeal] = await tx
        .select({ id: deals.id })
        .from(deals)
        .where(and(eq(deals.leadId, keep.id), ne(deals.stage, 'cancelled')))
        .limit(1)
      const stage = mergedStage(toStage(keep.stage), toStage(duplicate.stage), Boolean(liveDeal)).toLowerCase() as DbStage
      const fill: Partial<LeadRow> = {}
      for (const field of FILL) if (empty(keep[field]) && !empty(duplicate[field])) Object.assign(fill, { [field]: duplicate[field] })
      if (empty(keep.budget) && !empty(duplicate.budget)) {
        Object.assign(fill, { budget: duplicate.budget, budgetMin: duplicate.budgetMin, currency: duplicate.currency })
      }
      await tx
        .update(leads)
        .set({
          ...fill,
          stage,
          goldenVisa: keep.goldenVisa || duplicate.goldenVisa,
          missedCalls: Math.min(keep.missedCalls, duplicate.missedCalls),
          ...(stage !== 'lost' ? { lostReason: null } : {}),
        })
        .where(eq(leads.id, keep.id))
      await tx.update(leads).set({ archivedAt: new Date() }).where(and(eq(leads.id, duplicate.id), isNull(leads.archivedAt)))
      await tx.insert(activities).values({
        summary: 'Merged duplicate lead',
        type: 'note',
        notes: mergeNoteText({ name: duplicate.name, source: duplicate.source }),
        occurredAt: new Date(),
        leadId: keep.id,
        authorId: user.id,
        teamId: keep.teamId,
      })
      if (stage !== keep.stage) {
        await audit({
          actor: user,
          action: 'lead.update',
          entityType: 'lead',
          entityId: keep.id,
          teamId: keep.teamId,
          summary: `Updated ${keep.name} (stage, after a merge)`,
          changes: { stage: [keep.stage, stage] },
        })
      }
    })
    await audit({
      actor: user,
      action: 'lead.merge',
      entityType: 'lead',
      entityId: keep.id,
      teamId: keep.teamId,
      summary: `Merged duplicate ${duplicate.name} into ${keep.name}`,
      changes: { mergedLeadId: [duplicate.id, null] },
    })
    const [lead] = await scopedLeads(user, eq(leads.id, keep.id))
    if (!lead) return fail(NOT_AVAILABLE)
    return { ok: true, data: { lead } }
  } catch (error) {
    logError('mergeLeadsAction', error, { userId: user.id })
    return fail('The leads could not be merged. Nothing was changed.')
  }
}
