'use server'

// Archived leads (managers for their team, the admin for everyone): see them and
// bring one back. Archiving itself is archiveLeadAction in actions.ts. Duplicates
// archived by a merge are listed but cannot be restored: their history now lives
// on the lead they were merged into.

import { and, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/mysql-core'
import { db } from '@/db'
import { auditLog, leads, users } from '@/db/schema'
import type { Lead } from '@/data/mockData'
import { isAdminOrManager, leadDeleteScope } from '@/lib/access'
import { fail, NOT_AVAILABLE, SESSION_EXPIRED, throttle, type ActionResult } from '@/lib/action-helpers'
import { getCurrentAppUser } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import { scopedLeads } from '@/lib/crm-data'
import type { ArchivedLead } from '@/lib/crm-types'
import { isUuid } from '@/lib/lead-validation'
import { logError } from '@/lib/log'

const ONLY_MANAGERS = 'Only managers and administrators can see archived leads.'
const owner = alias(users, 'owner_user')
const keptLead = alias(leads, 'kept_lead')
const titleCase = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)

/** The id of the duplicate a lead.merge entry archived. */
const mergedId = sql<string>`json_unquote(json_extract(${auditLog.changes}, '$.mergedLeadId[0]'))`

/** Archived leads this person may restore, newest first. */
export async function listArchivedLeadsAction(): Promise<ActionResult<ArchivedLead[]>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isAdminOrManager(user)) return fail(ONLY_MANAGERS)
  try {
    const rows = await db
      .select({ lead: leads, agent: owner.name })
      .from(leads)
      .leftJoin(owner, eq(leads.assignedAgentId, owner.id))
      .where(and(isNotNull(leads.archivedAt), leadDeleteScope(user)))
      .orderBy(desc(leads.archivedAt))
      .limit(500)
    const ids = rows.map((row) => row.lead.id)
    const [archivedBy, merges] = ids.length
      ? await Promise.all([
          db
            .select({ leadId: auditLog.entityId, actor: auditLog.actorName })
            .from(auditLog)
            .where(and(eq(auditLog.action, 'lead.archive'), inArray(auditLog.entityId, ids)))
            .orderBy(desc(auditLog.createdAt)),
          db
            .select({ leadId: mergedId, keptName: keptLead.name })
            .from(auditLog)
            .leftJoin(keptLead, eq(keptLead.id, auditLog.entityId))
            .where(and(eq(auditLog.action, 'lead.merge'), inArray(mergedId, ids))),
        ])
      : [[], []]
    // Newest first, so the first entry per lead is the latest archiving.
    const byLead = new Map<string, string>()
    for (const row of archivedBy) if (row.leadId && !byLead.has(row.leadId)) byLead.set(row.leadId, row.actor)
    const mergedInto = new Map(merges.map((row) => [row.leadId, row.keptName ?? 'another lead']))
    return {
      ok: true,
      data: rows.map(({ lead, agent }) => ({
        id: lead.id,
        name: lead.name,
        phone: lead.phone,
        source: lead.source,
        stage: titleCase(lead.stage),
        agent: agent ?? 'Unassigned',
        archivedAtISO: (lead.archivedAt ?? new Date()).toISOString(),
        archivedBy: byLead.get(lead.id) ?? null,
        mergedInto: mergedInto.get(lead.id) ?? null,
      })),
    }
  } catch (error) {
    logError('listArchivedLeadsAction', error, { userId: user.id })
    return fail('Archived leads could not be loaded.')
  }
}

const MAX_BULK = 200

/** Archives several leads at once (the Leads page's bulk bar). Returns the ids archived. */
export async function archiveLeadsAction(leadIds: string[]): Promise<ActionResult<string[]>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isAdminOrManager(user)) return fail('Only managers and administrators can archive leads.')
  const ids = [...new Set(Array.isArray(leadIds) ? leadIds : [])].filter(isUuid)
  if (ids.length === 0) return fail('Choose the leads to archive.')
  if (ids.length > MAX_BULK) return fail(`Archive at most ${MAX_BULK} leads at a time.`)
  try {
    const found = await db
      .select({ id: leads.id, name: leads.name, teamId: leads.teamId })
      .from(leads)
      .where(and(inArray(leads.id, ids), isNull(leads.archivedAt), leadDeleteScope(user)))
    if (found.length === 0) return fail(NOT_AVAILABLE)
    await db
      .update(leads)
      .set({ archivedAt: new Date() })
      .where(and(inArray(leads.id, found.map((lead) => lead.id)), isNull(leads.archivedAt), leadDeleteScope(user)))
    for (const lead of found) {
      await audit({
        actor: user,
        action: 'lead.archive',
        entityType: 'lead',
        entityId: lead.id,
        teamId: lead.teamId,
        summary: `Archived lead ${lead.name}`,
      })
    }
    return { ok: true, data: found.map((lead) => lead.id) }
  } catch (error) {
    logError('archiveLeadsAction', error, { userId: user.id })
    return fail('The leads could not be archived.')
  }
}

/** Brings an archived lead back to every list, with its history, tasks and documents. */
export async function restoreLeadAction(leadId: string): Promise<ActionResult<Lead>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isAdminOrManager(user)) return fail('Only managers and administrators can restore leads.')
  if (!isUuid(leadId)) return fail(NOT_AVAILABLE)
  try {
    const [lead] = await db
      .select({ name: leads.name, teamId: leads.teamId })
      .from(leads)
      .where(and(eq(leads.id, leadId), isNotNull(leads.archivedAt), leadDeleteScope(user)))
      .limit(1)
    if (!lead) return fail(NOT_AVAILABLE)
    const [merged] = await db
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(and(eq(auditLog.action, 'lead.merge'), eq(mergedId, leadId)))
      .limit(1)
    if (merged) return fail('This duplicate was merged into another lead, which now holds its history. It cannot be restored.')
    const [result] = await db
      .update(leads)
      .set({ archivedAt: null })
      .where(and(eq(leads.id, leadId), isNotNull(leads.archivedAt), leadDeleteScope(user)))
    if (result.affectedRows === 0) return fail(NOT_AVAILABLE)
    await audit({
      actor: user,
      action: 'lead.restore',
      entityType: 'lead',
      entityId: leadId,
      teamId: lead.teamId,
      summary: `Restored archived lead ${lead.name}`,
    })
    const [restored] = await scopedLeads(user, and(eq(leads.id, leadId), isNull(leads.archivedAt)))
    if (!restored) return fail(NOT_AVAILABLE)
    return { ok: true, data: restored }
  } catch (error) {
    logError('restoreLeadAction', error, { userId: user.id })
    return fail('The lead could not be restored.')
  }
}
