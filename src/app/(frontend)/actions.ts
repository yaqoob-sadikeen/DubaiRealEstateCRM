'use server'

import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import {
  ACTIVITY_TYPES,
  crmTasks,
  activities,
  FINANCING,
  LEAD_CURRENCIES,
  LEAD_SOURCES,
  LEAD_STAGES,
  leads,
  privateNotes,
  protectedDocuments,
  PURPOSES,
  ROLES,
  users,
  type DbUser,
} from '@/db/schema'
import { isAdmin, leadScope, taskScope, userScope } from '@/lib/access'
import { getCurrentAppUser } from '@/lib/app-auth'
import { toTeamMember } from '@/lib/crm-data'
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

/** A lead the current user may see, or undefined. */
async function findLeadInScope(user: DbUser, leadId: unknown) {
  if (!isUuid(leadId)) return undefined
  const [lead] = await db
    .select()
    .from(leads)
    .where(and(eq(leads.id, leadId), leadScope(user)))
    .limit(1)
  return lead
}

/** The active agent with this name that the current user is allowed to assign. */
async function resolveAgent(user: DbUser, agentName: string) {
  const [agent] = await db
    .select()
    .from(users)
    .where(
      and(
        eq(users.name, agentName),
        eq(users.role, 'agent'),
        eq(users.active, true),
        userScope(user),
      ),
    )
    .limit(1)
  return agent
}

// ---------------------------------------------------------------------------
// Leads
// ---------------------------------------------------------------------------

export async function saveLeadAction(input: Lead): Promise<ActionResult<Lead['id']>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)

  const name = cleanText(input.name, 120)
  const phone = cleanText(input.phone, 40)
  const source = cleanText(input.source, 40)
  const stage = lowerChoice(input.stage)
  const currency = cleanText(input.currency, 8)
  const purpose = lowerChoice(input.purpose)
  const financing = lowerChoice(input.financing)
  const nextFollowUp = optionalDate(input.nextFollowUpISO)
  if (!name || !phone) return fail('Name and phone are required.')
  if (!oneOf(LEAD_SOURCES, source)) return fail('Choose a valid lead source.')
  if (!oneOf(LEAD_STAGES, stage)) return fail('Choose a valid pipeline stage.')
  if (!oneOf(LEAD_CURRENCIES, currency)) return fail('Choose a valid currency.')
  if (!oneOf(PURPOSES, purpose)) return fail('Choose a valid purpose.')
  if (!oneOf(FINANCING, financing)) return fail('Choose a valid financing option.')
  if (nextFollowUp === 'invalid') return fail('Choose a valid follow-up date.')

  try {
    const isNew = typeof input.id !== 'string' || input.id.startsWith('new-')
    const existing = isNew ? undefined : await findLeadInScope(user, input.id)
    if (!isNew && !existing) return fail('This lead no longer exists or you no longer have access to it.')

    const agentName = cleanText(input.agent, 120)
    let agent: DbUser | undefined
    if (agentName && agentName !== 'Unassigned') {
      agent = await resolveAgent(user, agentName)
      if (!agent) return fail('Choose an active agent from your team.')
    } else if (user.role === 'agent') {
      // Agents only see leads assigned to them, so keep new leads with them.
      agent = user
    }

    // Admins may file leads under any team (taken from the agent when there is one);
    // everyone else works inside their own team.
    const team = isAdmin(user)
      ? (agent?.teamId ?? existing?.teamId ?? (isUuid(input.teamId) ? input.teamId : null) ?? user.teamId)
      : user.teamId
    if (!team) return fail('A lead must belong to a team. Select an agent first.')
    if (agent && agent.teamId !== team) return fail('That agent belongs to a different team.')

    const data = {
      name,
      phone,
      email: cleanText(input.email, 254) || null,
      nationality: cleanText(input.nationality, 80) || null,
      residence: cleanText(input.residence, 80) || null,
      language: cleanText(input.language, 50) || null,
      source,
      sourceDetail: cleanText(input.sourceDetail, 200) || null,
      stage,
      budget: Number.isFinite(input.budget) && input.budget >= 0 ? input.budget : null,
      currency,
      purpose,
      area: cleanText(input.area, 120) || null,
      bedrooms: cleanText(input.bedrooms, 40) || null,
      financing,
      goldenVisa: Boolean(input.goldenVisa),
      nextFollowUp,
      assignedAgentId: agent?.id ?? null,
      teamId: team,
    }

    if (existing) {
      await db
        .update(leads)
        .set(data)
        .where(and(eq(leads.id, existing.id), leadScope(user)))
      return { ok: true, data: existing.id }
    }
    const id = crypto.randomUUID()
    await db.insert(leads).values({ id, ...data })
    return { ok: true, data: id }
  } catch {
    return fail('The lead could not be saved with your current permissions.')
  }
}

// ---------------------------------------------------------------------------
// Notes, activities and tasks
// ---------------------------------------------------------------------------

export async function savePrivateNoteAction(
  leadId: Lead['id'],
  bodyValue: string,
): Promise<ActionResult<string | number>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const body = cleanText(bodyValue, 5000)
  if (!body) return fail('Enter a private note before saving.')

  try {
    const lead = await findLeadInScope(user, leadId)
    if (!lead) return fail('This lead is not available to you.')
    const id = crypto.randomUUID()
    await db.insert(privateNotes).values({ id, body, leadId: lead.id, ownerId: user.id })
    return { ok: true, data: id }
  } catch {
    return fail('The private note could not be saved.')
  }
}

export async function saveActivityAction(
  leadId: Lead['id'],
  typeValue: string,
  notesValue: string,
  nextFollowUp?: string | null,
): Promise<ActionResult<string | number>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const type = lowerChoice(typeValue)
  const notes = cleanText(notesValue, 5000)
  const followUp = optionalDate(nextFollowUp)
  if (!oneOf(ACTIVITY_TYPES, type)) return fail('Choose a valid activity type.')
  if (!notes) return fail('Add notes before saving the activity.')
  if (followUp === 'invalid') return fail('Choose a valid follow-up date.')

  try {
    const lead = await findLeadInScope(user, leadId)
    if (!lead) return fail('This lead is not available to you.')
    const id = crypto.randomUUID()
    await db.transaction(async (tx) => {
      await tx.insert(activities).values({
        id,
        summary: `${type.charAt(0).toUpperCase()}${type.slice(1)} logged`,
        type,
        notes,
        occurredAt: new Date(),
        leadId: lead.id,
        authorId: user.id,
        teamId: lead.teamId,
      })
      if (followUp) {
        await tx.update(leads).set({ nextFollowUp: followUp }).where(eq(leads.id, lead.id))
      }
    })
    return { ok: true, data: id }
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
): Promise<ActionResult<string | number>> {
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
    })
    return { ok: true, data: id }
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
