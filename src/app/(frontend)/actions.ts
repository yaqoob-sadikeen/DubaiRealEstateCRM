'use server'

import { randomBytes } from 'crypto'
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, like, lt, ne, or } from 'drizzle-orm'
import { db } from '@/db'
import {
  ACTIVITY_TYPES,
  ASSIGNMENT_MODES,
  auditLog,
  crmTasks,
  activities,
  LEAD_SOURCES,
  integrationKeys,
  leadProperties,
  leads,
  messageTemplates,
  properties,
  propertyPhotos,
  PROPERTY_MARKETS,
  PROPERTY_STATUSES,
  PROPERTY_TYPES,
  protectedDocuments,
  ROLES,
  teams,
  users,
  viewings,
  VIEWING_STATUSES,
  type DbUser,
  pushSubscriptions,
} from '@/db/schema'
import {
  isAdmin,
  isAdminOrManager,
  leadDeleteScope,
  leadScope,
  propertyEditScope,
  taskScope,
  userScope,
  viewingScope,
} from '@/lib/access'
import {
  fail,
  findLeadInScope,
  NOT_AVAILABLE,
  SESSION_EXPIRED,
  throttle,
  type ActionResult,
} from '@/lib/action-helpers'
import { getCurrentAppUser } from '@/lib/app-auth'
import {
  existingPhoneKeys,
  loadCRMData,
  loadLeadDetail,
  loadTemplates,
  loadViewings,
  scopedLeads,
  toProperty,
  toTeamMember,
  type CRMInitialData,
} from '@/lib/crm-data'
import type {
  IntegrationKeyItem,
  LeadActivity,
  LeadDetailData,
  LeadDocument,
  LeadProperty,
  PropertyItem,
  TemplateItem,
  ViewingItem,
} from '@/lib/crm-types'
import { fallbackOwnerForTeam, pickAgentForTeam } from '@/lib/assignment'
import { createTeamFor, leaveTeam, managerOfTeam, moveLeadsToTeam } from '@/lib/team-structure'
import { messages } from '@/lib/notifications'
import { pushLater, sendPush } from '@/lib/push'
import { audit, diff } from '@/lib/audit'
import {
  cleanText,
  isUuid,
  lowerChoice,
  oneOf,
  optionalDate,
  validateLead,
  type LeadInput,
} from '@/lib/lead-validation'
import { hashKey } from '@/lib/integration-keys'
import { logError } from '@/lib/log'
import { recordMentions } from '@/lib/mention-notify'
import { phoneKey } from '@/lib/phone'
import { endSessions } from '@/lib/sessions'
import { applyStageEvent } from '@/lib/stage-automation'
import { activityEvent, type LeadAutomation } from '@/lib/stage-rules'
import { deleteStoredFile, saveFile } from '@/lib/storage'
import type { Lead, Role, TeamMember } from '@/data/mockData'

/** Lead fields whose changes are recorded in the audit log (never notes or contents). */
const AUDITED_LEAD_FIELDS = [
  'name',
  'phone',
  'whatsapp',
  'email',
  'stage',
  'assignedAgentId',
  'nextFollowUp',
  'budget',
  'budgetMin',
  'currency',
  'source',
  'lostReason',
  'teamId',
] as const satisfies readonly (keyof typeof leads.$inferSelect)[]

/** The active agent with this id that the current user is allowed to assign. */
/**
 * Someone this person may give a lead to: an active manager or agent in a team,
 * among the colleagues they can see. Admins never own leads.
 */
async function resolveAgent(user: DbUser, agentId: unknown) {
  if (!isUuid(agentId)) return undefined
  const [agent] = await db
    .select()
    .from(users)
    .where(
      and(
        eq(users.id, agentId),
        eq(users.active, true),
        inArray(users.role, ['agent', 'manager']),
        isNotNull(users.teamId),
        userScope(user),
      ),
    )
    .limit(1)
  return agent
}

const CHOOSE_OWNER = 'Choose a manager or agent to own this lead.'

/** The lead as the screens show it, freshly read back from the database. */
async function readLead(user: DbUser, leadId: string) {
  const [lead] = await scopedLeads(user, eq(leads.id, leadId))
  return lead
}

// ---------------------------------------------------------------------------
// Data refresh and lead detail
// ---------------------------------------------------------------------------

/** Fresh data for the signed-in person (used for refresh and pull-to-refresh). */
export async function refreshCRMDataAction(): Promise<ActionResult<CRMInitialData>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  try {
    return { ok: true, data: await loadCRMData(user) }
  } catch (error) {
    logError('refreshCRMDataAction', error, { userId: user.id })
    return fail('Could not refresh. Check your connection and try again.')
  }
}

export async function loadLeadDetailAction(leadId: Lead['id']): Promise<ActionResult<LeadDetailData>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isUuid(leadId)) return fail(NOT_AVAILABLE)
  try {
    const detail = await loadLeadDetail(user, leadId)
    return detail ? { ok: true, data: detail } : fail(NOT_AVAILABLE)
  } catch (error) {
    logError('loadLeadDetailAction', error, { userId: user.id })
    return fail('Could not load this lead’s history. Please try again.')
  }
}

// ---------------------------------------------------------------------------
// Leads
// ---------------------------------------------------------------------------


/** Creates or updates a lead; returns the saved lead as the screens show it. */
export async function saveLeadAction(input: Lead): Promise<ActionResult<Lead>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  const values = validateLead(input as LeadInput)
  if (typeof values === 'string') return fail(values)

  try {
    const isNew = typeof input.id !== 'string' || input.id.startsWith('new-')
    const existing = isNew ? undefined : await findLeadInScope(user, input.id)
    if (!isNew && !existing) return fail('This lead no longer exists or you no longer have access to it.')
    // A lead is won by converting it into a deal, which records the sale at the same time.
    if (values.stage === 'won' && existing?.stage !== 'won') {
      return fail('Use “Convert to deal” to mark a lead as won.')
    }

    // Every lead has an owner, a manager or an agent: the person chosen, or else
    // whoever saves it. Admins never own leads, so they always choose someone.
    const picked = input.agentId != null && input.agentId !== '' ? String(input.agentId) : null
    let agent: DbUser | undefined
    if (picked && picked === existing?.assignedAgentId) {
      ;[agent] = await db.select().from(users).where(eq(users.id, picked)).limit(1)
    } else if (picked && picked !== user.id) {
      agent = await resolveAgent(user, picked)
      if (!agent) return fail(isAdmin(user) ? CHOOSE_OWNER : 'Choose an active agent from your team, or yourself.')
    } else if (!isAdmin(user)) {
      agent = user
    }
    if (!agent || agent.role === 'admin') return fail(CHOOSE_OWNER)

    // Admins file the lead under the owner's team; everyone else works in their own.
    const team = isAdmin(user) ? (agent.teamId ?? existing?.teamId ?? null) : user.teamId
    if (!team) {
      return fail(isAdmin(user) ? CHOOSE_OWNER : 'You are not in a manager’s team yet. Ask the admin to add you.')
    }
    if (agent.teamId !== team) return fail('That person works in a different team.')

    const data = { ...values, assignedAgentId: agent.id, teamId: team }
    let id: string
    if (existing) {
      await db.update(leads).set(data).where(and(eq(leads.id, existing.id), leadScope(user)))
      id = existing.id
      // Given to someone in another team: its tasks, documents and deals go along.
      if (existing.teamId !== team) await moveLeadsToTeam([id], team)
      const changes = diff(existing, data, AUDITED_LEAD_FIELDS)
      if ('assignedAgentId' in changes) {
        // Record agent names rather than ids.
        const [previous] = existing.assignedAgentId
          ? await db.select({ name: users.name }).from(users).where(eq(users.id, existing.assignedAgentId)).limit(1)
          : []
        delete changes.assignedAgentId
        changes.agent = [previous?.name ?? 'Nobody', agent.name]
      }
      // Budget, area or bedrooms filled in on a lead whose stage was left alone.
      const detailsChanged = Object.keys(diff(existing, data, ['budget', 'area', 'bedrooms'])).length > 0
      if (detailsChanged && values.stage === existing.stage) {
        await applyStageEvent({ ...existing, ...data }, { kind: 'details', reason: 'budget and area added' }, user)
      }
      if (Object.keys(changes).length) {
        await audit({
          actor: user,
          action: 'lead.update',
          entityType: 'lead',
          entityId: id,
          teamId: team,
          summary: `Updated ${values.name} (${Object.keys(changes).join(', ')})`,
          changes,
        })
      }
    } else {
      id = crypto.randomUUID()
      await db.insert(leads).values({ id, ...data })
      await audit({
        actor: user,
        action: 'lead.create',
        entityType: 'lead',
        entityId: id,
        teamId: team,
        summary: `Created lead ${values.name}, assigned to ${agent.id === user.id ? 'themselves' : agent.name}`,
      })
    }
    // Tell the agent when someone else gives them the lead.
    const assignee = agent
    if (assignee.id !== user.id && existing?.assignedAgentId !== assignee.id) {
      const lead = { id, name: values.name, source: values.source }
      pushLater(() => sendPush([assignee.id], messages.leadAssigned(lead, user.name), { kind: 'assignments', urgent: true }))
    }
    // An agent who hands a lead to someone else can no longer read it back.
    const saved = await readLead(user, id)
    return {
      ok: true,
      data: saved ?? { ...input, id, agent: agent.name, agentId: agent.id },
    }
  } catch (error) {
    logError('saveLeadAction', error, { userId: user.id })
    return fail('The lead could not be saved with your current permissions.')
  }
}

/** Archives a lead (admins, and managers for their team): hidden everywhere but kept. */
export async function archiveLeadAction(leadId: Lead['id']): Promise<ActionResult> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isAdminOrManager(user)) return fail('Only managers and administrators can archive leads.')
  if (!isUuid(leadId)) return fail(NOT_AVAILABLE)
  try {
    const [lead] = await db
      .select({ name: leads.name, teamId: leads.teamId })
      .from(leads)
      .where(and(eq(leads.id, leadId), isNull(leads.archivedAt), leadDeleteScope(user)))
      .limit(1)
    if (!lead) return fail(NOT_AVAILABLE)
    const [result] = await db
      .update(leads)
      .set({ archivedAt: new Date() })
      .where(and(eq(leads.id, leadId), isNull(leads.archivedAt), leadDeleteScope(user)))
    if (result.affectedRows === 0) return fail(NOT_AVAILABLE)
    await audit({
      actor: user,
      action: 'lead.archive',
      entityType: 'lead',
      entityId: leadId,
      teamId: lead.teamId,
      summary: `Archived lead ${lead.name}`,
    })
    return { ok: true, data: undefined }
  } catch (error) {
    logError('archiveLeadAction', error, { userId: user.id })
    return fail('The lead could not be archived.')
  }
}

export type ImportRow = {
  name: string
  phone: string
  email?: string
  source?: string
  budget?: number | null
  currency?: string
  nationality?: string
  area?: string
  notes?: string
}

export type ImportResult = {
  created: number
  duplicates: string[]
  errors: { row: number; message: string }[]
}

/**
 * Imports leads from a spreadsheet. Rows whose phone already exists (or repeats
 * within the file) are skipped as duplicates; invalid rows are reported.
 */
export async function importLeadsAction(
  rows: ImportRow[],
  /** Admins: the manager whose team receives the leads. */
  managerId?: string | null,
): Promise<ActionResult<ImportResult>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!Array.isArray(rows) || rows.length === 0) return fail('The file has no leads to import.')
  if (rows.length > 1000) return fail('Import up to 1,000 leads at a time.')
  let team = user.teamId
  let teamManager: DbUser | null = user.role === 'manager' ? user : null
  if (isAdmin(user)) {
    if (!isUuid(managerId)) return fail('Choose the manager whose team gets these leads.')
    const [manager] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, managerId), eq(users.role, 'manager'), eq(users.active, true)))
      .limit(1)
    if (!manager?.teamId) return fail('Choose the manager whose team gets these leads.')
    team = manager.teamId
    teamManager = manager
  }
  if (!team) return fail('You are not in a manager’s team yet, so you cannot import leads.')

  const errors: ImportResult['errors'] = []
  const duplicates: string[] = []
  const prepared: Array<{ row: number; values: Exclude<ReturnType<typeof validateLead>, string> }> = []
  rows.forEach((raw, index) => {
    const source = LEAD_SOURCES.find(
      (item) => item.toLowerCase() === cleanText(raw.source, 40).toLowerCase(),
    )
    const values = validateLead({
      name: raw.name,
      phone: raw.phone,
      email: raw.email,
      nationality: raw.nationality,
      area: raw.area,
      source: source ?? 'Referral',
      sourceDetail: source ? '' : cleanText(raw.source, 200),
      stage: 'new',
      budget: typeof raw.budget === 'number' ? raw.budget : null,
      currency: cleanText(raw.currency, 8).toUpperCase() || 'AED',
      purpose: 'investment',
      financing: 'unknown',
    })
    if (typeof values === 'string') errors.push({ row: index + 2, message: values })
    else prepared.push({ row: index + 2, values })
  })

  try {
    const taken = await existingPhoneKeys(
      prepared.map((item) => item.values.phoneKey).filter((key): key is string => Boolean(key)),
    )
    const seen = new Set<string>()
    const toInsert = prepared.filter(({ values }) => {
      const key = values.phoneKey ?? values.phone
      if (taken.has(key) || seen.has(key)) {
        duplicates.push(`${values.name} (${values.phone})`)
        return false
      }
      seen.add(key)
      return true
    })
    // Agents keep imported leads; otherwise the team's routing (if on) shares them out,
    // and with routing off they go to the team's manager.
    const owners: Array<string | null> = []
    if (toInsert.length > 0) {
      for (let i = 0; i < toInsert.length; i++) {
        owners.push(
          user.role === 'agent'
            ? user.id
            : ((await pickAgentForTeam(team))?.id ?? teamManager?.id ?? (await fallbackOwnerForTeam(team))?.id ?? null),
        )
      }
      await db.transaction(async (tx) => {
        for (const [index, { values }] of toInsert.entries()) {
          await tx.insert(leads).values({ ...values, assignedAgentId: owners[index], teamId: team })
        }
      })
    }
    if (toInsert.length > 0) {
      const perAgent = new Map<string, number>()
      for (const owner of owners) {
        if (owner && owner !== user.id) perAgent.set(owner, (perAgent.get(owner) ?? 0) + 1)
      }
      for (const [agentId, total] of perAgent) {
        pushLater(() => sendPush([agentId], messages.leadsAssigned(total, user.name), { kind: 'assignments', urgent: true }))
      }
      await audit({
        actor: user,
        action: 'lead.import',
        entityType: 'lead',
        summary: `Imported ${toInsert.length} lead${toInsert.length === 1 ? '' : 's'} from CSV${
          duplicates.length ? ` (${duplicates.length} duplicates skipped)` : ''
        }`,
      })
    }
    return { ok: true, data: { created: toInsert.length, duplicates, errors } }
  } catch (error) {
    logError('importLeadsAction', error, { userId: user.id })
    return fail('The import could not be completed. No leads were added.')
  }
}

// ---------------------------------------------------------------------------
// Interested properties
// ---------------------------------------------------------------------------

export async function saveLeadPropertyAction(
  leadId: Lead['id'],
  input: { id?: string; name: string; detail?: string; price?: string; propertyId?: string | null },
): Promise<ActionResult<LeadProperty>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  const name = cleanText(input.name, 160)
  if (!name) return fail('Enter the property or project name.')
  const detail = cleanText(input.detail, 200)
  const price = cleanText(input.price, 80)
  try {
    const lead = await findLeadInScope(user, leadId)
    if (!lead) return fail(NOT_AVAILABLE)
    if (input.id) {
      if (!isUuid(input.id)) return fail('This property could not be found.')
      const [result] = await db
        .update(leadProperties)
        .set({ name, detail: detail || null, price: price || null })
        .where(and(eq(leadProperties.id, input.id), eq(leadProperties.leadId, lead.id)))
      if (result.affectedRows === 0) return fail('This property could not be found.')
      return { ok: true, data: { id: input.id, name, detail, price } }
    }
    // Link to the inventory when the property came from there.
    let propertyId: string | null = null
    if (input.propertyId) {
      if (!isUuid(input.propertyId)) return fail('This property could not be found.')
      const [listing] = await db.select({ id: properties.id }).from(properties).where(eq(properties.id, input.propertyId)).limit(1)
      if (!listing) return fail('This property could not be found.')
      propertyId = listing.id
    }
    const id = crypto.randomUUID()
    await db.insert(leadProperties).values({
      id,
      leadId: lead.id,
      propertyId,
      name,
      detail: detail || null,
      price: price || null,
      createdById: user.id,
    })
    return { ok: true, data: { id, name, detail, price } }
  } catch (error) {
    logError('saveLeadPropertyAction', error, { userId: user.id })
    return fail('The property could not be saved.')
  }
}

export async function deleteLeadPropertyAction(
  leadId: Lead['id'],
  propertyId: string,
): Promise<ActionResult> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isUuid(propertyId)) return fail('This property could not be found.')
  try {
    const lead = await findLeadInScope(user, leadId)
    if (!lead) return fail(NOT_AVAILABLE)
    await db
      .delete(leadProperties)
      .where(and(eq(leadProperties.id, propertyId), eq(leadProperties.leadId, lead.id)))
    return { ok: true, data: undefined }
  } catch (error) {
    logError('deleteLeadPropertyAction', error, { userId: user.id })
    return fail('The property could not be removed.')
  }
}

// ---------------------------------------------------------------------------
// Activities and tasks
// ---------------------------------------------------------------------------

/**
 * Logs a call, WhatsApp, email, meeting, viewing or note on a lead. Optionally
 * records when it happened and moves the lead's next follow-up.
 */
export async function saveActivityAction(
  leadId: Lead['id'],
  typeValue: string,
  notesValue: string,
  nextFollowUp?: string | null,
  occurredAtValue?: string | null,
): Promise<ActionResult<LeadActivity & { automation?: LeadAutomation }>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  const type = lowerChoice(typeValue)
  const notes = cleanText(notesValue, 5000)
  const followUp = optionalDate(nextFollowUp)
  const occurred = optionalDate(occurredAtValue)
  if (!oneOf(ACTIVITY_TYPES, type)) return fail('Choose a valid activity type.')
  if (!notes) return fail('Add notes before saving the activity.')
  if (followUp === 'invalid') return fail('Choose a valid follow-up date.')
  if (occurred === 'invalid') return fail('Choose a valid date for the activity.')
  const occurredAt = occurred ?? new Date()
  if (occurredAt.getTime() > Date.now() + 5 * 60_000) {
    return fail('An activity can’t be logged in the future. Add a task instead.')
  }

  try {
    const lead = await findLeadInScope(user, leadId)
    if (!lead) return fail(NOT_AVAILABLE)
    const id = crypto.randomUUID()
    await db.transaction(async (tx) => {
      await tx.insert(activities).values({
        id,
        summary: `${type.charAt(0).toUpperCase()}${type.slice(1)} logged`,
        type,
        notes,
        occurredAt,
        leadId: lead.id,
        authorId: user.id,
        teamId: lead.teamId,
      })
      if (followUp) {
        await tx.update(leads).set({ nextFollowUp: followUp }).where(eq(leads.id, lead.id))
      }
    })
    // "@Leila call him before 5": tell the colleagues mentioned.
    await recordMentions(lead, id, notes, user).catch((error) => logError('recordMentions', error, { userId: user.id }))
    // Calls, meetings and messages move the lead forward (Settings → Pipeline & sources).
    const event = activityEvent(type, notes)
    const automation = event ? await applyStageEvent(lead, event, user, { at: occurredAt }) : undefined
    return {
      ok: true,
      data: { id, type, notes, occurredAt: occurredAt.toISOString(), author: user.name, automation },
    }
  } catch (error) {
    logError('saveActivityAction', error, { userId: user.id })
    return fail('The activity could not be saved.')
  }
}

export async function saveTaskAction(
  leadId: Lead['id'] | null,
  titleValue: string,
  dueAtValue: string,
): Promise<ActionResult<string | number>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  const title = cleanText(titleValue, 160)
  const dueAt = new Date(dueAtValue)
  if (!title) return fail('Enter a task title.')
  if (Number.isNaN(dueAt.getTime())) return fail('Choose a valid due date.')

  try {
    let team = user.teamId
    let linkedLead: string | null = null
    if (leadId) {
      const lead = await findLeadInScope(user, leadId)
      if (!lead) return fail('This lead is not available to you.')
      team = lead.teamId
      linkedLead = lead.id
    }
    if (!team) return fail('A task must belong to a team.')
    const id = crypto.randomUUID()
    await db.insert(crmTasks).values({
      id,
      title,
      leadId: linkedLead,
      assigneeId: user.id,
      teamId: team,
      dueAt,
      status: 'open',
    })
    return { ok: true, data: id }
  } catch (error) {
    logError('saveTaskAction', error, { userId: user.id })
    return fail('The task could not be saved.')
  }
}

export async function setTaskStatusAction(
  taskId: string | number,
  completed: boolean,
): Promise<ActionResult> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isUuid(taskId)) return fail('This task could not be found.')
  try {
    const [result] = await db
      .update(crmTasks)
      .set({ status: completed ? 'completed' : 'open' })
      .where(and(eq(crmTasks.id, taskId), taskScope(user)))
    if (result.affectedRows === 0) return fail('This task could not be found.')
    return { ok: true, data: undefined }
  } catch (error) {
    logError('setTaskStatusAction', error, { userId: user.id })
    return fail('The task could not be updated.')
  }
}

export async function updateTaskAction(
  taskId: string | number,
  leadId: Lead['id'] | null,
  titleValue: string,
  dueAtValue: string,
  completed: boolean,
): Promise<ActionResult> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isUuid(taskId)) return fail('This task could not be found.')
  const title = cleanText(titleValue, 160)
  const dueAt = new Date(dueAtValue)
  if (!title) return fail('Enter a task title.')
  if (Number.isNaN(dueAt.getTime())) return fail('Choose a valid due date.')

  try {
    const [task] = await db
      .select()
      .from(crmTasks)
      .where(and(eq(crmTasks.id, taskId), taskScope(user)))
      .limit(1)
    if (!task) return fail('This task could not be found.')
    let linkedLead: string | null = null
    let team = task.teamId
    if (leadId) {
      const lead = await findLeadInScope(user, leadId)
      if (!lead) return fail('This lead is not available to you.')
      linkedLead = lead.id
      team = lead.teamId
    }
    await db
      .update(crmTasks)
      .set({ title, leadId: linkedLead, teamId: team, dueAt, status: completed ? 'completed' : 'open' })
      .where(and(eq(crmTasks.id, task.id), taskScope(user)))
    return { ok: true, data: undefined }
  } catch (error) {
    logError('updateTaskAction', error, { userId: user.id })
    return fail('The task could not be updated.')
  }
}

export async function deleteTaskAction(taskId: string | number): Promise<ActionResult> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isUuid(taskId)) return fail('This task could not be found.')
  try {
    const [task] = await db
      .select({ title: crmTasks.title, teamId: crmTasks.teamId })
      .from(crmTasks)
      .where(and(eq(crmTasks.id, taskId), taskScope(user)))
      .limit(1)
    if (!task) return fail('This task could not be found.')
    const [result] = await db.delete(crmTasks).where(and(eq(crmTasks.id, taskId), taskScope(user)))
    if (result.affectedRows === 0) return fail('This task could not be found.')
    await audit({
      actor: user,
      action: 'task.delete',
      entityType: 'task',
      entityId: taskId,
      teamId: task.teamId,
      summary: `Deleted task “${task.title}”`,
    })
    return { ok: true, data: undefined }
  } catch (error) {
    logError('deleteTaskAction', error, { userId: user.id })
    return fail('The task could not be deleted.')
  }
}

// ---------------------------------------------------------------------------
// Protected documents
// ---------------------------------------------------------------------------

const UPLOAD_TYPES = [
  'passport',
  'emirates-id',
  'visa',
  'proof-of-funds',
  'reservation-form',
  'spa',
  'other',
] as const
const ALLOWED_MIME = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
])
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024

export async function uploadProtectedDocumentAction(
  formData: FormData,
): Promise<ActionResult<LeadDocument>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  const file = formData.get('file')
  const type = cleanText(formData.get('documentType'), 40)
  if (!(file instanceof File) || file.size === 0) return fail('Choose a file to upload.')
  if (file.size > MAX_UPLOAD_BYTES) return fail('Files must be 15 MB or smaller.')
  const mimeType = file.type || 'application/octet-stream'
  const isSafeImage = mimeType.startsWith('image/') && mimeType !== 'image/svg+xml'
  if (!ALLOWED_MIME.has(mimeType) && !isSafeImage) {
    return fail('Upload a PDF, Word document or image.')
  }
  if (!oneOf(UPLOAD_TYPES, type)) return fail('Choose a valid document type.')

  const id = crypto.randomUUID()
  const storageKey = `protected-documents/${id}`
  try {
    const lead = await findLeadInScope(user, formData.get('leadId'))
    if (!lead) return fail('Choose a lead for this document.')
    const fileName = cleanText(file.name, 255) || 'document'
    const createdAt = new Date()
    await saveFile(storageKey, Buffer.from(await file.arrayBuffer()))
    await db.insert(protectedDocuments).values({
      id,
      title: fileName.slice(0, 160),
      documentType: type,
      leadId: lead.id,
      teamId: lead.teamId,
      uploadedById: user.id,
      fileName,
      mimeType,
      fileSize: file.size,
      storageKey,
      createdAt,
    })
    await audit({
      actor: user,
      action: 'document.upload',
      entityType: 'document',
      entityId: id,
      teamId: lead.teamId,
      summary: `Uploaded ${type} document for ${lead.name}`,
    })
    return {
      ok: true,
      data: {
        id,
        title: fileName.slice(0, 160),
        documentType: type,
        fileSize: file.size,
        createdAt: createdAt.toISOString(),
        uploadedBy: user.name,
        url: isAdminOrManager(user) ? `/api/documents/${id}` : undefined,
      },
    }
  } catch (error) {
    logError('uploadProtectedDocumentAction', error, { userId: user.id })
    await deleteStoredFile(storageKey)
    return fail('The secure document could not be uploaded.')
  }
}

// ---------------------------------------------------------------------------
// Team (admins only)
// ---------------------------------------------------------------------------

const roleFrom = (value: unknown) => {
  const role = lowerChoice(value)
  return oneOf(ROLES, role) ? role : null
}

/** Number of leads someone owns, and agents someone manages. */
async function ownedLeadCount(memberId: string) {
  const [row] = await db.select({ value: count() }).from(leads).where(eq(leads.assignedAgentId, memberId))
  return row?.value ?? 0
}
async function agentsUnder(manager: DbUser) {
  if (!manager.teamId) return 0
  const [row] = await db
    .select({ value: count() })
    .from(users)
    .where(and(eq(users.teamId, manager.teamId), eq(users.role, 'agent')))
  return row?.value ?? 0
}

/**
 * Adds a staff member ahead of their first sign-in. A manager gets a team of
 * their own; an agent joins the chosen manager's team (or none yet).
 */
export async function addStaffAction(
  nameValue: string,
  emailValue: string,
  roleValue: Role,
  managerId?: string | number | null,
): Promise<ActionResult<TeamMember>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isAdmin(user)) return fail('Only administrators can add staff.')
  const name = cleanText(nameValue, 120)
  const email = cleanText(emailValue, 254).toLowerCase()
  const role = roleFrom(roleValue)
  if (!name) return fail('Enter the staff member’s name.')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Enter a valid email address.')
  if (!role) return fail('Choose a valid role.')

  try {
    const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1)
    if (taken) return fail('A staff member with this email already exists.')
    let manager: DbUser | undefined
    if (role === 'agent' && managerId != null && managerId !== '') {
      if (!isUuid(managerId)) return fail('Choose a manager from the list.')
      ;[manager] = await db
        .select()
        .from(users)
        .where(and(eq(users.id, managerId), eq(users.role, 'manager'), isNotNull(users.teamId)))
        .limit(1)
      if (!manager) return fail('Choose a manager from the list.')
    }
    const id = crypto.randomUUID()
    await db.transaction(async (tx) => {
      const teamId =
        role === 'manager' ? await createTeamFor(name, tx) : role === 'admin' ? user.teamId : (manager?.teamId ?? null)
      await tx.insert(users).values({ id, name, email, role, teamId, active: true, languages: ['English'] })
    })
    const [created] = await db.select().from(users).where(eq(users.id, id)).limit(1)
    await audit({
      actor: user,
      action: 'staff.add',
      entityType: 'user',
      entityId: id,
      teamId: created.teamId,
      summary: `Added ${name} as ${role}${manager ? ` under ${manager.name}` : ''}`,
    })
    return { ok: true, data: toTeamMember(created) }
  } catch (error) {
    logError('addStaffAction', error, { userId: user.id })
    return fail('The staff member could not be added.')
  }
}

/**
 * Changes a staff member's role or approves/deactivates their account, keeping
 * the hierarchy whole: a new manager gets a team of their own; a manager can only
 * stop being one once their agents work under someone else; admins own no leads.
 */
export async function updateStaffAction(
  memberId: string | number,
  roleValue: Role,
  active: boolean,
): Promise<ActionResult<TeamMember>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isAdmin(user)) return fail('Only administrators can change staff access.')
  const role = roleFrom(roleValue)
  if (!role) return fail('Choose a valid role.')
  if (!isUuid(memberId)) return fail('This staff member could not be found.')
  if (memberId === user.id && (role !== 'admin' || !active)) {
    return fail('You cannot remove your own administrator access.')
  }

  try {
    const [member] = await db.select().from(users).where(eq(users.id, memberId)).limit(1)
    if (!member) return fail('This staff member could not be found.')
    if (role !== member.role) {
      if (member.role === 'manager' && (await agentsUnder(member)) > 0) {
        return fail(`Move ${member.name}’s agents to another manager first.`)
      }
      if (role === 'admin') {
        const owned = await ownedLeadCount(member.id)
        if (owned > 0) return fail(`${member.name} still owns ${owned} lead${owned === 1 ? '' : 's'}. Give them to someone else first.`)
      }
    }
    let teamId = member.teamId
    await db.transaction(async (tx) => {
      if (role === 'manager' && member.role !== 'manager') {
        // A new manager runs a new team; their own clients follow the usual hand-over rule.
        teamId = await createTeamFor(member.name, tx)
        await leaveTeam(member, teamId, tx)
      } else if (role === 'admin' && !teamId) {
        teamId = user.teamId
      }
      await tx.update(users).set({ role, active, teamId }).where(eq(users.id, memberId))
    })
    if (member.active && !active) {
      // Deactivated: off every device now, and no more notifications.
      await endSessions({ userId: member.id })
      await db.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, member.id))
    }
    const changes = diff(member, { role, active, teamId }, ['role', 'active', 'teamId'])
    if (Object.keys(changes).length) {
      await audit({
        actor: user,
        action: 'staff.update',
        entityType: 'user',
        entityId: memberId,
        teamId,
        summary: changes.active && active && !member.active
          ? `Approved ${member.name} as ${role}`
          : `Changed ${member.name} (${Object.keys(changes).join(', ')})`,
        changes,
      })
    }
    return { ok: true, data: toTeamMember({ ...member, role, active, teamId }) }
  } catch (error) {
    logError('updateStaffAction', error, { userId: user.id })
    return fail('The staff member could not be updated.')
  }
}

/**
 * Puts an agent under a manager, or takes them out (managerId null). Managers
 * choose their own agents: they can take on an agent nobody manages and let their
 * own agents go, but never take another manager's agent. Admins can move anyone.
 * The agent's clients stay with their old manager (see leaveTeam).
 */
export async function setAgentManagerAction(
  agentId: string | number,
  managerId: string | number | null,
): Promise<ActionResult<TeamMember>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isAdminOrManager(user)) return fail('Only managers and administrators can choose who works in a team.')
  if (!isUuid(agentId)) return fail('This agent could not be found.')
  if (managerId !== null && !isUuid(managerId)) return fail('Choose a manager from the list.')

  try {
    const [agent] = await db.select().from(users).where(and(eq(users.id, agentId), eq(users.role, 'agent'))).limit(1)
    if (!agent) return fail('This agent could not be found.')
    const current = await managerOfTeam(agent.teamId)
    let manager: DbUser | null = null
    if (managerId) {
      ;[manager] = await db
        .select()
        .from(users)
        .where(and(eq(users.id, managerId), eq(users.role, 'manager'), isNotNull(users.teamId)))
        .limit(1)
      if (!manager) return fail('Choose a manager from the list.')
    }
    if (!isAdmin(user)) {
      if (managerId && managerId !== user.id) return fail('You can only add agents to your own team.')
      if (managerId && current && current.id !== user.id) {
        return fail(`${agent.name} already works under ${current.name}. An agent works under one manager at a time.`)
      }
      if (!managerId && current?.id !== user.id) return fail(`${agent.name} does not work under you.`)
    }
    if (manager && current?.id === manager.id) return { ok: true, data: toTeamMember(agent) }

    const teamId = manager?.teamId ?? null
    const result = await db.transaction(async (tx) => {
      const handOver = await leaveTeam(agent, teamId, tx)
      await tx.update(users).set({ teamId }).where(eq(users.id, agent.id))
      return handOver
    })
    const clients =
      result.handedOver > 0
        ? `; ${result.handedOver} lead${result.handedOver === 1 ? '' : 's'} handed to ${result.to?.name}`
        : result.moved > 0
          ? `; ${result.moved} lead${result.moved === 1 ? '' : 's'} moved with them`
          : ''
    await audit({
      actor: user,
      action: 'staff.team',
      entityType: 'user',
      entityId: agent.id,
      teamId: teamId ?? agent.teamId,
      summary: manager
        ? `${agent.name} now works under ${manager.name}${clients}`
        : `${agent.name} no longer works under ${current?.name ?? 'a manager'}${clients}`,
      changes: { manager: [current?.name ?? null, manager?.name ?? null] },
    })
    return { ok: true, data: toTeamMember({ ...agent, teamId }) }
  } catch (error) {
    logError('setAgentManagerAction', error, { userId: user.id })
    return fail('The team could not be changed.')
  }
}

// ---------------------------------------------------------------------------
// Audit log (admins only)
// ---------------------------------------------------------------------------

export type AuditItem = {
  id: string
  at: string
  actor: string
  action: string
  summary: string
  changes: Record<string, [unknown, unknown]> | null
}

const AUDIT_CATEGORIES = ['auth', 'lead', 'deal', 'property', 'viewing', 'document', 'staff', 'task'] as const

/** One page (newest first) of the audit log, optionally one category (e.g. "document"). */
export async function loadAuditLogAction(input: {
  before?: string | null
  category?: string | null
}): Promise<ActionResult<{ items: AuditItem[]; next: string | null }>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isAdmin(user)) return fail('Only administrators can view the audit log.')
  const before = optionalDate(input.before)
  if (before === 'invalid') return fail('Invalid page.')
  const category = AUDIT_CATEGORIES.find((item) => item === input.category)
  const PAGE = 50
  try {
    const rows = await db
      .select()
      .from(auditLog)
      .where(
        and(
          before ? lt(auditLog.createdAt, before) : undefined,
          category ? like(auditLog.action, `${category}.%`) : undefined,
        ),
      )
      .orderBy(desc(auditLog.createdAt))
      .limit(PAGE + 1)
    const page = rows.slice(0, PAGE)
    return {
      ok: true,
      data: {
        items: page.map((row) => ({
          id: row.id,
          at: row.createdAt.toISOString(),
          actor: row.actorName,
          action: row.action,
          summary: row.summary,
          changes: row.changes ?? null,
        })),
        next: rows.length > PAGE ? page[page.length - 1].createdAt.toISOString() : null,
      },
    }
  } catch (error) {
    logError('loadAuditLogAction', error, { userId: user.id })
    return fail('The audit log could not be loaded.')
  }
}

// ---------------------------------------------------------------------------
// Duplicate detection
// ---------------------------------------------------------------------------

export type DuplicateMatch = {
  /** Only set when this person may open the existing lead. */
  id: string | null
  name: string | null
  agent: string | null
  stage: string | null
  matchedOn: 'phone' | 'email'
}

/**
 * Leads that already use this phone (any format) or email. Leads the person may
 * not see are reported without any client details.
 */
export async function findDuplicatesAction(input: {
  phone?: string
  email?: string
  excludeId?: string | number | null
}): Promise<ActionResult<DuplicateMatch[]>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  const key = phoneKey(cleanText(input.phone, 40))
  const email = cleanText(input.email, 254).toLowerCase()
  if (!key && !email) return { ok: true, data: [] }
  try {
    const rows = await db
      .select({ id: leads.id, phoneKey: leads.phoneKey, email: leads.email })
      .from(leads)
      .where(
        and(
          isNull(leads.archivedAt),
          or(key ? eq(leads.phoneKey, key) : undefined, email ? eq(leads.email, email) : undefined),
          isUuid(input.excludeId) ? ne(leads.id, input.excludeId) : undefined,
        ),
      )
      .limit(5)
    if (rows.length === 0) return { ok: true, data: [] }
    const visible = await scopedLeads(user, inArray(leads.id, rows.map((row) => row.id)))
    return {
      ok: true,
      data: rows.map((row) => {
        const seen = visible.find((lead) => lead.id === row.id)
        return {
          id: seen ? row.id : null,
          name: seen?.name ?? null,
          agent: seen?.agent ?? null,
          stage: seen?.stage ?? null,
          matchedOn: key && row.phoneKey === key ? 'phone' : 'email',
        }
      }),
    }
  } catch (error) {
    logError('findDuplicatesAction', error, { userId: user.id })
    return fail('Could not check for duplicates.')
  }
}

// ---------------------------------------------------------------------------
// Property inventory
// ---------------------------------------------------------------------------

export type PropertyInput = Partial<Omit<PropertyItem, 'createdById' | 'createdBy'>> & {
  title: string
  area: string
  priceAED: number
}

const optionalInt = (value: unknown, max: number) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max ? value : null

export async function savePropertyAction(input: PropertyInput): Promise<ActionResult<PropertyItem>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  const title = cleanText(input.title, 160)
  const area = cleanText(input.area, 120)
  const propertyType = cleanText(input.propertyType, 20) || 'apartment'
  const market = cleanText(input.market, 20) || 'ready'
  const status = cleanText(input.status, 20) || 'available'
  const bedrooms = optionalInt(input.bedrooms, 20)
  if (!title) return fail('Enter a title for the property.')
  if (!area) return fail('Enter the area or community.')
  if (!(typeof input.priceAED === 'number' && input.priceAED > 0 && input.priceAED < 1e12)) {
    return fail('Enter the price in AED.')
  }
  if (bedrooms === null) return fail('Enter the number of bedrooms (0 for a studio).')
  if (!oneOf(PROPERTY_TYPES, propertyType)) return fail('Choose a valid property type.')
  if (!oneOf(PROPERTY_MARKETS, market)) return fail('Choose off-plan, ready or resale.')
  if (!oneOf(PROPERTY_STATUSES, status)) return fail('Choose a valid status.')
  const values = {
    title,
    area,
    propertyType,
    market,
    status,
    bedrooms,
    bathrooms: optionalInt(input.bathrooms, 20),
    sizeSqft: optionalInt(input.sizeSqft, 1_000_000),
    priceAED: Math.round(input.priceAED),
    developer: cleanText(input.developer, 120) || null,
    project: cleanText(input.project, 160) || null,
    handover: cleanText(input.handover, 40) || null,
    paymentPlan: cleanText(input.paymentPlan, 120) || null,
    permitNumber: cleanText(input.permitNumber, 40) || null,
    description: cleanText(input.description, 3000) || null,
  }
  // Portal listings use the brokerage's paid listing credits: managers and admins decide.
  const portals = isAdminOrManager(user)
    ? { publishPropertyFinder: input.publishPropertyFinder === true, publishBayut: input.publishBayut === true }
    : null
  if (portals && (portals.publishPropertyFinder || portals.publishBayut) && !values.permitNumber) {
    return fail('Add the DLD / Trakheesi permit number before listing the property on the portals.')
  }
  try {
    let id: string
    if (input.id) {
      if (!isUuid(input.id)) return fail('This property could not be found.')
      const [existing] = await db
        .select()
        .from(properties)
        .where(and(eq(properties.id, input.id), propertyEditScope(user)))
        .limit(1)
      if (!existing) return fail('Only managers, admins or whoever added this property can change it.')
      if (!portals && (existing.publishPropertyFinder || existing.publishBayut) && !values.permitNumber) {
        return fail('This property is listed on the portals, so it needs its permit number.')
      }
      const update = { ...values, ...(portals ?? {}) }
      await db.update(properties).set(update).where(eq(properties.id, existing.id))
      id = existing.id
      const changes = diff(existing, update, [
        'title',
        'priceAED',
        'status',
        'area',
        'bedrooms',
        ...(portals ? (['publishPropertyFinder', 'publishBayut'] as const) : []),
      ])
      if (Object.keys(changes).length) {
        await audit({
          actor: user,
          action: 'property.update',
          entityType: 'property',
          entityId: id,
          summary: `Updated property ${title} (${Object.keys(changes).join(', ')})`,
          changes,
        })
      }
    } else {
      id = crypto.randomUUID()
      await db.insert(properties).values({ id, ...values, ...(portals ?? {}), createdById: user.id })
      await audit({
        actor: user,
        action: 'property.create',
        entityType: 'property',
        entityId: id,
        summary: `Added property ${title} (${area})`,
      })
    }
    const [row] = await db.select().from(properties).where(eq(properties.id, id)).limit(1)
    const [creator] = row.createdById
      ? await db.select({ name: users.name }).from(users).where(eq(users.id, row.createdById)).limit(1)
      : []
    const photos = await db
      .select({ id: propertyPhotos.id })
      .from(propertyPhotos)
      .where(eq(propertyPhotos.propertyId, id))
      .orderBy(asc(propertyPhotos.sortOrder), asc(propertyPhotos.createdAt))
    return { ok: true, data: toProperty(row, creator?.name ?? null, photos.map((photo) => photo.id)) }
  } catch (error) {
    logError('savePropertyAction', error, { userId: user.id })
    return fail('The property could not be saved.')
  }
}

export async function deletePropertyAction(propertyId: string): Promise<ActionResult> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isAdminOrManager(user)) return fail('Only managers and administrators can delete properties.')
  if (!isUuid(propertyId)) return fail('This property could not be found.')
  try {
    const [row] = await db.select({ title: properties.title }).from(properties).where(eq(properties.id, propertyId)).limit(1)
    if (!row) return fail('This property could not be found.')
    const photos = await db
      .select({ storageKey: propertyPhotos.storageKey })
      .from(propertyPhotos)
      .where(eq(propertyPhotos.propertyId, propertyId))
    await db.delete(properties).where(eq(properties.id, propertyId))
    // Photo rows go with the property; remove their files too.
    await Promise.all(photos.map((photo) => deleteStoredFile(photo.storageKey)))
    await audit({
      actor: user,
      action: 'property.delete',
      entityType: 'property',
      entityId: propertyId,
      summary: `Deleted property ${row.title}`,
    })
    return { ok: true, data: undefined }
  } catch (error) {
    logError('deletePropertyAction', error, { userId: user.id })
    return fail('The property could not be deleted.')
  }
}

// ---------------------------------------------------------------------------
// Viewings
// ---------------------------------------------------------------------------


const viewingNotice = (viewing: ViewingItem) => ({
  leadId: viewing.leadId,
  leadName: viewing.leadName,
  place: viewing.propertyTitle || viewing.location,
  at: new Date(viewing.scheduledAt),
})

/** "21 Dec" in Dubai time (for timeline notes that stay true after the day passes). */
const dubaiShortDate = (date: Date) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dubai' }).format(date)

/** Schedules a viewing; leads in an early stage move to "Viewing" (when that rule is on). */
export async function scheduleViewingAction(input: {
  leadId: Lead['id']
  propertyId?: string | null
  location?: string
  scheduledAt: string
}): Promise<ActionResult<{ viewing: ViewingItem; lead: Lead | null }>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  const scheduledAt = optionalDate(input.scheduledAt)
  const location = cleanText(input.location, 200)
  if (!scheduledAt || scheduledAt === 'invalid') return fail('Choose the date and time of the viewing.')
  if (!input.propertyId && !location) return fail('Choose a property or enter the location.')
  try {
    const lead = await findLeadInScope(user, input.leadId)
    if (!lead) return fail(NOT_AVAILABLE)
    let propertyId: string | null = null
    if (input.propertyId) {
      if (!isUuid(input.propertyId)) return fail('This property could not be found.')
      const [property] = await db.select({ id: properties.id }).from(properties).where(eq(properties.id, input.propertyId)).limit(1)
      if (!property) return fail('This property could not be found.')
      propertyId = property.id
    }
    const id = crypto.randomUUID()
    // The lead's agent runs the viewing; otherwise whoever schedules it.
    const agentId = lead.assignedAgentId ?? user.id
    await db.insert(viewings).values({
      id,
      leadId: lead.id,
      propertyId,
      location: location || null,
      scheduledAt,
      agentId,
      teamId: lead.teamId,
    })
    await applyStageEvent(lead, { kind: 'viewing-booked', reason: `viewing booked for ${dubaiShortDate(scheduledAt)}` }, user)
    await audit({
      actor: user,
      action: 'viewing.schedule',
      entityType: 'viewing',
      entityId: id,
      teamId: lead.teamId,
      summary: `Scheduled a viewing for ${lead.name}`,
    })
    const [viewing] = await loadViewings(user, eq(viewings.id, id))
    const [freshLead] = await scopedLeads(user, eq(leads.id, lead.id))
    if (!viewing) return fail('The viewing was saved but is assigned to another agent.')
    if (agentId !== user.id) {
      const booked = viewingNotice(viewing)
      pushLater(() => sendPush([agentId], messages.viewingBooked(booked, user.name), { kind: 'assignments' }))
    }
    return { ok: true, data: { viewing, lead: freshLead ?? null } }
  } catch (error) {
    logError('scheduleViewingAction', error, { userId: user.id })
    return fail('The viewing could not be scheduled.')
  }
}

/** Reschedules a viewing or records its result (completed with feedback, cancelled, no-show). */
export async function updateViewingAction(
  viewingId: string,
  input: { status?: string; outcome?: string; scheduledAt?: string; offer?: boolean },
): Promise<ActionResult<ViewingItem & { automation?: LeadAutomation }>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isUuid(viewingId)) return fail('This viewing could not be found.')
  const statusText = input.status ? cleanText(input.status, 20) : undefined
  const status = statusText && oneOf(VIEWING_STATUSES, statusText) ? statusText : undefined
  const outcome = cleanText(input.outcome, 3000)
  const scheduledAt = optionalDate(input.scheduledAt)
  if (statusText && !status) return fail('Choose a valid status.')
  if (scheduledAt === 'invalid') return fail('Choose a valid date and time.')
  try {
    const [current] = await loadViewings(user, eq(viewings.id, viewingId))
    if (!current) return fail('This viewing could not be found.')
    await db
      .update(viewings)
      .set({
        ...(status ? { status } : {}),
        ...(outcome ? { outcome } : {}),
        ...(scheduledAt ? { scheduledAt } : {}),
      })
      .where(and(eq(viewings.id, viewingId), viewingScope(user)))
    const [lead] = await db.select().from(leads).where(eq(leads.id, current.leadId)).limit(1)
    const offer = status === 'completed' && input.offer === true
    let automation: LeadAutomation | undefined
    if (status && status !== current.status && (status === 'completed' || status === 'no-show') && lead) {
      // The result goes on the lead's timeline too.
      await db.insert(activities).values({
        summary: status === 'completed' ? 'Viewing completed' : 'Viewing no-show',
        type: 'viewing',
        notes:
          status === 'completed'
            ? `Viewing of ${current.propertyTitle || current.location}${offer ? ' · Making an offer' : ''}${outcome ? ` — ${outcome}` : ''}`
            : `Client did not attend the viewing of ${current.propertyTitle || current.location}`,
        occurredAt: new Date(),
        leadId: current.leadId,
        authorId: user.id,
        teamId: lead.teamId,
      })
      if (status === 'completed') {
        automation = await applyStageEvent(
          lead,
          offer ? { kind: 'offer', reason: 'viewing done, making an offer' } : { kind: 'viewing-done', reason: 'viewing done' },
          user,
        )
      }
    }
    if (status && status !== current.status) {
      await audit({
        actor: user,
        action: 'viewing.update',
        entityType: 'viewing',
        entityId: viewingId,
        summary: `Viewing for ${current.leadName} marked ${status}`,
        changes: { status: [current.status, status] },
      })
    }
    const [updated] = await loadViewings(user, eq(viewings.id, viewingId))
    const moved = scheduledAt && scheduledAt.getTime() !== new Date(current.scheduledAt).getTime()
    if (updated && moved && updated.status === 'scheduled' && updated.agentId !== user.id) {
      const booked = viewingNotice(updated)
      pushLater(() => sendPush([updated.agentId], messages.viewingBooked(booked, user.name, true), { kind: 'assignments' }))
    }
    return { ok: true, data: { ...updated, automation } }
  } catch (error) {
    logError('updateViewingAction', error, { userId: user.id })
    return fail('The viewing could not be updated.')
  }
}

// ---------------------------------------------------------------------------
// WhatsApp templates, lead routing and integration keys (admins)
// ---------------------------------------------------------------------------

export async function saveTemplatesAction(
  input: Array<{ name: string; body: string }>,
): Promise<ActionResult<TemplateItem[]>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isAdmin(user)) return fail('Only administrators can change message templates.')
  if (!Array.isArray(input) || input.length > 30) return fail('Keep it to 30 templates or fewer.')
  const rows = input.map((item, index) => ({
    id: crypto.randomUUID(),
    name: cleanText(item.name, 80),
    body: cleanText(item.body, 1000),
    sortOrder: index,
  }))
  if (rows.some((row) => !row.name || !row.body)) return fail('Every template needs a name and a message.')
  try {
    await db.transaction(async (tx) => {
      await tx.delete(messageTemplates)
      if (rows.length) await tx.insert(messageTemplates).values(rows)
    })
    await audit({
      actor: user,
      action: 'settings.templates',
      entityType: 'settings',
      summary: `Saved ${rows.length} WhatsApp template${rows.length === 1 ? '' : 's'}`,
    })
    return { ok: true, data: await loadTemplates() }
  } catch (error) {
    logError('saveTemplatesAction', error, { userId: user.id })
    return fail('The templates could not be saved.')
  }
}

export async function setAssignmentModeAction(teamId: string, mode: string): Promise<ActionResult> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isAdmin(user)) return fail('Only administrators can change lead routing.')
  if (!isUuid(teamId)) return fail('This team could not be found.')
  if (!oneOf(ASSIGNMENT_MODES, mode)) return fail('Choose a valid routing option.')
  try {
    const [team] = await db.select().from(teams).where(eq(teams.id, teamId)).limit(1)
    if (!team) return fail('This team could not be found.')
    await db.update(teams).set({ assignmentMode: mode }).where(eq(teams.id, teamId))
    await audit({
      actor: user,
      action: 'settings.routing',
      entityType: 'team',
      entityId: teamId,
      teamId,
      summary: `Lead routing for ${team.name} set to ${mode}`,
      changes: { assignmentMode: [team.assignmentMode, mode] },
    })
    return { ok: true, data: undefined }
  } catch (error) {
    logError('setAssignmentModeAction', error, { userId: user.id })
    return fail('Lead routing could not be changed.')
  }
}

export async function listIntegrationKeysAction(): Promise<ActionResult<IntegrationKeyItem[]>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isAdmin(user)) return fail('Only administrators can manage integrations.')
  try {
    const rows = await db
      .select({ key: integrationKeys, teamName: teams.name })
      .from(integrationKeys)
      .innerJoin(teams, eq(integrationKeys.teamId, teams.id))
      .orderBy(desc(integrationKeys.createdAt))
    return {
      ok: true,
      data: rows.map(({ key, teamName }) => ({
        id: key.id,
        name: key.name,
        source: key.source,
        teamId: key.teamId,
        teamName,
        keyPrefix: key.keyPrefix,
        active: key.active,
        lastUsedAt: key.lastUsedAt ? key.lastUsedAt.toISOString() : null,
        createdAt: key.createdAt.toISOString(),
      })),
    }
  } catch (error) {
    logError('listIntegrationKeysAction', error, { userId: user.id })
    return fail('Integrations could not be loaded.')
  }
}

/** Creates a key for the inbound-lead API. The key is returned once and only its hash is stored. */
export async function createIntegrationKeyAction(input: {
  name: string
  source: string
  teamId: string
}): Promise<ActionResult<{ key: string }>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isAdmin(user)) return fail('Only administrators can manage integrations.')
  const name = cleanText(input.name, 80)
  const source = cleanText(input.source, 40)
  if (!name) return fail('Give the connection a name, e.g. “Bayut via Zapier”.')
  if (!oneOf(LEAD_SOURCES, source)) return fail('Choose the lead source.')
  if (!isUuid(input.teamId)) return fail('Choose the team that receives these leads.')
  try {
    const [team] = await db.select({ id: teams.id }).from(teams).where(eq(teams.id, input.teamId)).limit(1)
    if (!team) return fail('Choose the team that receives these leads.')
    const key = `svk_${randomBytes(24).toString('base64url')}`
    const id = crypto.randomUUID()
    await db.insert(integrationKeys).values({
      id,
      name,
      source,
      teamId: team.id,
      keyHash: hashKey(key),
      keyPrefix: key.slice(0, 10),
      createdById: user.id,
    })
    await audit({
      actor: user,
      action: 'settings.integration_create',
      entityType: 'integration',
      entityId: id,
      teamId: team.id,
      summary: `Created integration key “${name}” (${source})`,
    })
    return { ok: true, data: { key } }
  } catch (error) {
    logError('createIntegrationKeyAction', error, { userId: user.id })
    return fail('The key could not be created.')
  }
}

export async function revokeIntegrationKeyAction(keyId: string): Promise<ActionResult> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isAdmin(user)) return fail('Only administrators can manage integrations.')
  if (!isUuid(keyId)) return fail('This key could not be found.')
  try {
    const [key] = await db.select({ name: integrationKeys.name }).from(integrationKeys).where(eq(integrationKeys.id, keyId)).limit(1)
    if (!key) return fail('This key could not be found.')
    await db.update(integrationKeys).set({ active: false }).where(eq(integrationKeys.id, keyId))
    await audit({
      actor: user,
      action: 'settings.integration_revoke',
      entityType: 'integration',
      entityId: keyId,
      summary: `Revoked integration key “${key.name}”`,
    })
    return { ok: true, data: undefined }
  } catch (error) {
    logError('revokeIntegrationKeyAction', error, { userId: user.id })
    return fail('The key could not be revoked.')
  }
}
