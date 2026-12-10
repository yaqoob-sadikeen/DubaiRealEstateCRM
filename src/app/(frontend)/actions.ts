'use server'

import { and, eq, isNull } from 'drizzle-orm'
import { db } from '@/db'
import {
  ACTIVITY_TYPES,
  crmTasks,
  activities,
  FINANCING,
  LEAD_CURRENCIES,
  LEAD_SOURCES,
  LEAD_STAGES,
  leadProperties,
  leads,
  privateNotes,
  protectedDocuments,
  PURPOSES,
  ROLES,
  users,
  type DbUser,
} from '@/db/schema'
import { isAdmin, isAdminOrManager, leadDeleteScope, leadScope, taskScope, userScope } from '@/lib/access'
import { getCurrentAppUser } from '@/lib/app-auth'
import {
  existingPhones,
  loadCRMData,
  loadLeadDetail,
  scopedLeads,
  toTeamMember,
  type CRMInitialData,
} from '@/lib/crm-data'
import type {
  LeadActivity,
  LeadDetailData,
  LeadDocument,
  LeadProperty,
  PrivateNote,
} from '@/lib/crm-types'
import { deleteStoredFile, saveFile } from '@/lib/storage'
import type { Lead, Role, TeamMember } from '@/data/mockData'

type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; fields?: Record<string, string> }

const fail = (error: string, fields?: Record<string, string>): ActionResult<never> => ({
  ok: false,
  error,
  fields,
})

const SESSION_EXPIRED = 'Your session has expired. Please sign in again.'
const NOT_AVAILABLE = 'This lead is not available to you.'

const cleanText = (value: unknown, max: number) =>
  typeof value === 'string' ? value.trim().slice(0, max) : ''

const lowerChoice = (value: unknown) => cleanText(value, 40).toLowerCase()

const oneOf = <T extends readonly string[]>(values: T, value: string): value is T[number] =>
  values.includes(value)

const optionalDate = (value: unknown): Date | null | 'invalid' => {
  if (value === null || value === undefined || value === '') return null
  const date = new Date(String(value))
  return Number.isNaN(date.getTime()) ? 'invalid' : date
}

const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value)

const optionalAmount = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null

/** A (non-archived) lead the current user may see, or undefined. */
async function findLeadInScope(user: DbUser, leadId: unknown) {
  if (!isUuid(leadId)) return undefined
  const [lead] = await db
    .select()
    .from(leads)
    .where(and(eq(leads.id, leadId), isNull(leads.archivedAt), leadScope(user)))
    .limit(1)
  return lead
}

/** The active agent with this id that the current user is allowed to assign. */
async function resolveAgent(user: DbUser, agentId: unknown) {
  if (!isUuid(agentId)) return undefined
  const [agent] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, agentId), eq(users.role, 'agent'), eq(users.active, true), userScope(user)))
    .limit(1)
  return agent
}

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
  try {
    return { ok: true, data: await loadCRMData(user) }
  } catch {
    return fail('Could not refresh. Check your connection and try again.')
  }
}

export async function loadLeadDetailAction(leadId: Lead['id']): Promise<ActionResult<LeadDetailData>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  if (!isUuid(leadId)) return fail(NOT_AVAILABLE)
  try {
    const detail = await loadLeadDetail(user, leadId)
    return detail ? { ok: true, data: detail } : fail(NOT_AVAILABLE)
  } catch {
    return fail('Could not load this lead’s history. Please try again.')
  }
}

// ---------------------------------------------------------------------------
// Leads
// ---------------------------------------------------------------------------

type LeadInput = {
  name: string
  phone: string
  whatsapp?: string
  email?: string
  nationality?: string
  residence?: string
  language?: string
  source: string
  sourceDetail?: string
  stage: string
  budget?: number | null
  budgetMin?: number | null
  currency: string
  purpose: string
  area?: string
  bedrooms?: string
  financing: string
  goldenVisa?: boolean
  nextFollowUpISO?: string | null
  agentId?: string | number | null
  lostReason?: string | null
}

/** Checks and normalises lead fields; returns an error message or the row values. */
function validateLead(input: LeadInput) {
  const name = cleanText(input.name, 120)
  const phone = cleanText(input.phone, 40)
  const source = cleanText(input.source, 40)
  const stage = lowerChoice(input.stage)
  const currency = cleanText(input.currency, 8).toUpperCase()
  const purpose = lowerChoice(input.purpose)
  const financing = lowerChoice(input.financing || 'unknown')
  const nextFollowUp = optionalDate(input.nextFollowUpISO)
  const email = cleanText(input.email, 254).toLowerCase()
  if (!name) return 'Enter the client’s name.'
  if (!/\d{5,}/.test(phone.replace(/\D/g, ''))) return 'Enter a valid phone number.'
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Enter a valid email address.'
  if (!oneOf(LEAD_SOURCES, source)) return 'Choose a valid lead source.'
  if (!oneOf(LEAD_STAGES, stage)) return 'Choose a valid pipeline stage.'
  if (!oneOf(LEAD_CURRENCIES, currency)) return 'Choose a valid currency.'
  if (!oneOf(PURPOSES, purpose)) return 'Choose a valid purpose.'
  if (!oneOf(FINANCING, financing)) return 'Choose a valid financing option.'
  if (nextFollowUp === 'invalid') return 'Choose a valid follow-up date.'
  const budget = optionalAmount(input.budget)
  const budgetMin = optionalAmount(input.budgetMin)
  if (budget && budgetMin && budgetMin > budget) return 'The minimum budget is higher than the maximum.'
  const whatsapp = cleanText(input.whatsapp, 40)
  return {
    name,
    phone,
    whatsapp: whatsapp && whatsapp !== phone ? whatsapp : null,
    email: email || null,
    nationality: cleanText(input.nationality, 80) || null,
    residence: cleanText(input.residence, 80) || null,
    language: cleanText(input.language, 50) || null,
    source,
    sourceDetail: cleanText(input.sourceDetail, 200) || null,
    stage,
    budget,
    budgetMin,
    currency,
    purpose,
    area: cleanText(input.area, 255) || null,
    bedrooms: cleanText(input.bedrooms, 40) || null,
    financing,
    goldenVisa: Boolean(input.goldenVisa),
    nextFollowUp,
    lostReason: stage === 'lost' ? cleanText(input.lostReason, 200) || null : null,
  }
}

/** Creates or updates a lead; returns the saved lead as the screens show it. */
export async function saveLeadAction(input: Lead): Promise<ActionResult<Lead>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const values = validateLead(input as LeadInput)
  if (typeof values === 'string') return fail(values)

  try {
    const isNew = typeof input.id !== 'string' || input.id.startsWith('new-')
    const existing = isNew ? undefined : await findLeadInScope(user, input.id)
    if (!isNew && !existing) return fail('This lead no longer exists or you no longer have access to it.')

    let agent: DbUser | undefined
    if (input.agentId != null && input.agentId !== '') {
      agent = await resolveAgent(user, input.agentId)
      if (!agent) return fail('Choose an active agent from your team.')
    } else if (user.role === 'agent') {
      // Agents only see leads assigned to them, so their leads stay with them.
      agent = user
    }

    // Admins may file leads under any team (taken from the agent when there is one);
    // everyone else works inside their own team.
    const team = isAdmin(user)
      ? (agent?.teamId ?? existing?.teamId ?? (isUuid(input.teamId) ? input.teamId : null) ?? user.teamId)
      : user.teamId
    if (!team) return fail('A lead must belong to a team. Select an agent first.')
    if (agent && agent.teamId !== team) return fail('That agent belongs to a different team.')

    const data = { ...values, assignedAgentId: agent?.id ?? null, teamId: team }
    let id: string
    if (existing) {
      await db.update(leads).set(data).where(and(eq(leads.id, existing.id), leadScope(user)))
      id = existing.id
    } else {
      id = crypto.randomUUID()
      await db.insert(leads).values({ id, ...data })
    }
    // An agent who hands a lead to someone else can no longer read it back.
    const saved = await readLead(user, id)
    return {
      ok: true,
      data: saved ?? { ...input, id, agent: agent?.name ?? 'Unassigned', agentId: agent?.id ?? null },
    }
  } catch {
    return fail('The lead could not be saved with your current permissions.')
  }
}

/** Archives a lead (admins, and managers for their team): hidden everywhere but kept. */
export async function archiveLeadAction(leadId: Lead['id']): Promise<ActionResult> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  if (!isAdminOrManager(user)) return fail('Only managers and administrators can archive leads.')
  if (!isUuid(leadId)) return fail(NOT_AVAILABLE)
  try {
    const [result] = await db
      .update(leads)
      .set({ archivedAt: new Date() })
      .where(and(eq(leads.id, leadId), isNull(leads.archivedAt), leadDeleteScope(user)))
    if (result.affectedRows === 0) return fail(NOT_AVAILABLE)
    return { ok: true, data: undefined }
  } catch {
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
export async function importLeadsAction(rows: ImportRow[]): Promise<ActionResult<ImportResult>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  if (!Array.isArray(rows) || rows.length === 0) return fail('The file has no leads to import.')
  if (rows.length > 1000) return fail('Import up to 1,000 leads at a time.')
  const team = user.teamId
  if (!team) return fail('Your account must belong to a team before importing.')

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
    const taken = await existingPhones(user, prepared.map((item) => item.values.phone))
    const seen = new Set<string>()
    const toInsert = prepared.filter(({ values }) => {
      if (taken.has(values.phone) || seen.has(values.phone)) {
        duplicates.push(`${values.name} (${values.phone})`)
        return false
      }
      seen.add(values.phone)
      return true
    })
    const assignedAgentId = user.role === 'agent' ? user.id : null
    if (toInsert.length > 0) {
      await db.transaction(async (tx) => {
        for (const { values } of toInsert) {
          await tx.insert(leads).values({ ...values, assignedAgentId, teamId: team })
        }
      })
    }
    return { ok: true, data: { created: toInsert.length, duplicates, errors } }
  } catch {
    return fail('The import could not be completed. No leads were added.')
  }
}

// ---------------------------------------------------------------------------
// Interested properties
// ---------------------------------------------------------------------------

export async function saveLeadPropertyAction(
  leadId: Lead['id'],
  input: { id?: string; name: string; detail?: string; price?: string },
): Promise<ActionResult<LeadProperty>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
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
    const id = crypto.randomUUID()
    await db.insert(leadProperties).values({
      id,
      leadId: lead.id,
      name,
      detail: detail || null,
      price: price || null,
      createdById: user.id,
    })
    return { ok: true, data: { id, name, detail, price } }
  } catch {
    return fail('The property could not be saved.')
  }
}

export async function deleteLeadPropertyAction(
  leadId: Lead['id'],
  propertyId: string,
): Promise<ActionResult> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  if (!isUuid(propertyId)) return fail('This property could not be found.')
  try {
    const lead = await findLeadInScope(user, leadId)
    if (!lead) return fail(NOT_AVAILABLE)
    await db
      .delete(leadProperties)
      .where(and(eq(leadProperties.id, propertyId), eq(leadProperties.leadId, lead.id)))
    return { ok: true, data: undefined }
  } catch {
    return fail('The property could not be removed.')
  }
}

// ---------------------------------------------------------------------------
// Notes, activities and tasks
// ---------------------------------------------------------------------------

export async function savePrivateNoteAction(
  leadId: Lead['id'],
  bodyValue: string,
): Promise<ActionResult<PrivateNote>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const body = cleanText(bodyValue, 5000)
  if (!body) return fail('Enter a private note before saving.')

  try {
    const lead = await findLeadInScope(user, leadId)
    if (!lead) return fail(NOT_AVAILABLE)
    const id = crypto.randomUUID()
    const createdAt = new Date()
    await db.insert(privateNotes).values({ id, body, leadId: lead.id, ownerId: user.id, createdAt })
    return { ok: true, data: { id, body, createdAt: createdAt.toISOString() } }
  } catch {
    return fail('The private note could not be saved.')
  }
}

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
): Promise<ActionResult<LeadActivity>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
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
    return {
      ok: true,
      data: { id, type, notes, occurredAt: occurredAt.toISOString(), author: user.name },
    }
  } catch {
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
  } catch {
    return fail('The task could not be saved.')
  }
}

export async function setTaskStatusAction(
  taskId: string | number,
  completed: boolean,
): Promise<ActionResult> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  if (!isUuid(taskId)) return fail('This task could not be found.')
  try {
    const [result] = await db
      .update(crmTasks)
      .set({ status: completed ? 'completed' : 'open' })
      .where(and(eq(crmTasks.id, taskId), taskScope(user)))
    if (result.affectedRows === 0) return fail('This task could not be found.')
    return { ok: true, data: undefined }
  } catch {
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
  } catch {
    return fail('The task could not be updated.')
  }
}

export async function deleteTaskAction(taskId: string | number): Promise<ActionResult> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  if (!isUuid(taskId)) return fail('This task could not be found.')
  try {
    const [result] = await db.delete(crmTasks).where(and(eq(crmTasks.id, taskId), taskScope(user)))
    if (result.affectedRows === 0) return fail('This task could not be found.')
    return { ok: true, data: undefined }
  } catch {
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
  } catch {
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

/**
 * Adds a staff member ahead of their first sign-in. They join the admin's team
 * and can sign in with Google or create an account with this email.
 */
export async function addStaffAction(
  nameValue: string,
  emailValue: string,
  roleValue: Role,
): Promise<ActionResult<TeamMember>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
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
    const id = crypto.randomUUID()
    await db
      .insert(users)
      .values({ id, name, email, role, teamId: user.teamId, active: true, languages: ['English'] })
    const [created] = await db.select().from(users).where(eq(users.id, id)).limit(1)
    return { ok: true, data: toTeamMember(created) }
  } catch {
    return fail('The staff member could not be added.')
  }
}

/** Changes a staff member's role or approves/deactivates their account. */
export async function updateStaffAction(
  memberId: string | number,
  roleValue: Role,
  active: boolean,
): Promise<ActionResult<TeamMember>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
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
    // Approved sign-ups without a team join the approving admin's team.
    const teamId = member.teamId ?? (active ? user.teamId : null)
    await db.update(users).set({ role, active, teamId }).where(eq(users.id, memberId))
    return { ok: true, data: toTeamMember({ ...member, role, active, teamId }) }
  } catch {
    return fail('The staff member could not be updated.')
  }
}
