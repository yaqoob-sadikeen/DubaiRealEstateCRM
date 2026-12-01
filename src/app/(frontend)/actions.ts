'use server'

import config from '@payload-config'
import { getPayload } from 'payload'
import { getCurrentAppUser } from '@/lib/app-auth'
import type { Lead } from '@/data/mockData'

type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; fields?: Record<string, string> }

const fail = (error: string, fields?: Record<string, string>): ActionResult<never> => ({
  ok: false,
  error,
  fields,
})

const cleanText = (value: unknown, max: number) =>
  typeof value === 'string' ? value.trim().slice(0, max) : ''

const idOf = (value: unknown): string | number | null => {
  if (typeof value === 'string' || typeof value === 'number') return value
  if (value && typeof value === 'object' && 'id' in value) {
    const id = (value as { id?: unknown }).id
    return typeof id === 'string' || typeof id === 'number' ? id : null
  }
  return null
}

const stageValues = [
  'new',
  'contacted',
  'qualified',
  'viewing',
  'negotiation',
  'won',
  'lost',
] as const
const sources = [
  'Bayut',
  'Property Finder',
  'Meta Ads',
  'Social Media',
  'Events',
  'Referral',
  'Roadshow',
] as const
const currencies = ['AED', 'INR', 'LKR', 'USD', 'GBP', 'EUR'] as const
const purposes = ['end-use', 'investment', 'both'] as const
const financingValues = ['cash', 'mortgage', 'unknown'] as const

const lowerChoice = (value: unknown) => cleanText(value, 40).toLowerCase()

async function resolveAgent(
  user: NonNullable<Awaited<ReturnType<typeof getCurrentAppUser>>>,
  agentName: string,
) {
  if (!agentName || agentName === 'Unassigned') return null
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: 'users',
    where: { and: [{ name: { equals: agentName } }, { role: { equals: 'agent' } }] },
    depth: 0,
    limit: 1,
    overrideAccess: false,
    user,
  })
  return result.docs[0] ?? null
}

export async function saveLeadAction(input: Lead): Promise<ActionResult<Lead['id']>> {
  const user = await getCurrentAppUser()
  if (!user) return fail('Your session has expired. Please sign in again.')

  const name = cleanText(input.name, 120)
  const phone = cleanText(input.phone, 40)
  const source = cleanText(input.source, 40)
  const stage = lowerChoice(input.stage)
  const currency = cleanText(input.currency, 8)
  const purpose = lowerChoice(input.purpose)
  const financing = lowerChoice(input.financing)
  if (!name || !phone) return fail('Name and phone are required.')
  if (!sources.some((value) => value === source)) return fail('Choose a valid lead source.')
  if (!stageValues.some((value) => value === stage)) return fail('Choose a valid pipeline stage.')
  if (!currencies.some((value) => value === currency)) return fail('Choose a valid currency.')
  if (!purposes.some((value) => value === purpose)) return fail('Choose a valid purpose.')
  if (!financingValues.some((value) => value === financing)) {
    return fail('Choose a valid financing option.')
  }

  try {
    const payload = await getPayload({ config })
    const assignedAgent = await resolveAgent(user, input.agent)
    const userTeam = idOf(user.team)
    const agentTeam = idOf(assignedAgent?.team)
    const team = userTeam || agentTeam || input.teamId
    if (!team) return fail('A lead must belong to a team. Select an agent first.')

    const data = {
      name,
      phone,
      email: cleanText(input.email, 254) || null,
      nationality: cleanText(input.nationality, 80) || null,
      residence: cleanText(input.residence, 80) || null,
      language: cleanText(input.language, 50) || null,
      source: source as (typeof sources)[number],
      sourceDetail: cleanText(input.sourceDetail, 200) || null,
      stage: stage as (typeof stageValues)[number],
      budget: Number.isFinite(input.budget) ? input.budget : null,
      currency: currency as (typeof currencies)[number],
      purpose: purpose as (typeof purposes)[number],
      area: cleanText(input.area, 120) || null,
      bedrooms: cleanText(input.bedrooms, 40) || null,
      financing: financing as (typeof financingValues)[number],
      goldenVisa: Boolean(input.goldenVisa),
      nextFollowUp: input.nextFollowUpISO || null,
      assignedAgent: assignedAgent?.id ? String(assignedAgent.id) : null,
      team: String(team),
    }

    const existing = typeof input.id === 'string' && !input.id.startsWith('new-')
    const saved = existing
      ? await payload.update({
          collection: 'leads',
          id: String(input.id),
          data,
          depth: 0,
          overrideAccess: false,
          user,
        })
      : await payload.create({
          collection: 'leads',
          data,
          depth: 0,
          overrideAccess: false,
          user,
        })
    return { ok: true, data: 'id' in saved ? saved.id : String(input.id) }
  } catch {
    return fail('The lead could not be saved with your current permissions.')
  }
}

export async function savePrivateNoteAction(
  leadId: Lead['id'],
  bodyValue: string,
): Promise<ActionResult<string | number>> {
  const user = await getCurrentAppUser()
  if (!user) return fail('Your session has expired. Please sign in again.')
  const body = cleanText(bodyValue, 5000)
  if (!body) return fail('Enter a private note before saving.')

  try {
    const payload = await getPayload({ config })
    const note = await payload.create({
      collection: 'private-notes',
      data: { title: 'Private lead note', body, lead: String(leadId), owner: user.id },
      depth: 0,
      overrideAccess: false,
      user,
    })
    return { ok: true, data: note.id }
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
  if (!user) return fail('Your session has expired. Please sign in again.')
  const type = lowerChoice(typeValue)
  const notes = cleanText(notesValue, 5000)
  const allowedTypes = ['note', 'call', 'whatsapp', 'email', 'meeting', 'viewing'] as const
  if (!allowedTypes.includes(type as (typeof allowedTypes)[number])) {
    return fail('Choose a valid activity type.')
  }
  if (!notes) return fail('Add notes before saving the activity.')

  try {
    const payload = await getPayload({ config })
    const lead = await payload.findByID({
      collection: 'leads',
      id: String(leadId),
      depth: 0,
      overrideAccess: false,
      user,
    })
    const team = idOf(lead.team)
    if (!team) return fail('This lead is not linked to a team.')

    const activity = await payload.create({
      collection: 'activities',
      data: {
        summary: `${type.charAt(0).toUpperCase()}${type.slice(1)} logged`,
        type: type as (typeof allowedTypes)[number],
        notes,
        occurredAt: new Date().toISOString(),
        lead: lead.id,
        author: user.id,
        team: String(team),
      },
      depth: 0,
      overrideAccess: false,
      user,
    })

    if (nextFollowUp) {
      await payload.update({
        collection: 'leads',
        id: lead.id,
        data: { nextFollowUp },
        depth: 0,
        overrideAccess: false,
        user,
      })
    }
    return { ok: true, data: activity.id }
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
  if (!user) return fail('Your session has expired. Please sign in again.')
  const title = cleanText(titleValue, 160)
  const dueAt = new Date(dueAtValue)
  if (!title) return fail('Enter a task title.')
  if (Number.isNaN(dueAt.getTime())) return fail('Choose a valid due date.')

  try {
    const payload = await getPayload({ config })
    let team = idOf(user.team)
    if (leadId) {
      const lead = await payload.findByID({
        collection: 'leads',
        id: String(leadId),
        depth: 0,
        overrideAccess: false,
        user,
      })
      team = idOf(lead.team)
    }
    if (!team) return fail('A task must belong to a team.')
    const task = await payload.create({
      collection: 'crm-tasks',
      data: {
        title,
        lead: leadId ? String(leadId) : null,
        assignee: user.id,
        team: String(team),
        dueAt: dueAt.toISOString(),
        status: 'open',
      },
      depth: 0,
      overrideAccess: false,
      user,
    })
    return { ok: true, data: task.id }
  } catch {
    return fail('The task could not be saved.')
  }
}

export async function setTaskStatusAction(
  taskId: string | number,
  completed: boolean,
): Promise<ActionResult> {
  const user = await getCurrentAppUser()
  if (!user) return fail('Your session has expired. Please sign in again.')
  try {
    const payload = await getPayload({ config })
    await payload.update({
      collection: 'crm-tasks',
      id: String(taskId),
      data: { status: completed ? 'completed' : 'open' },
      depth: 0,
      overrideAccess: false,
      user,
    })
    return { ok: true, data: undefined }
  } catch {
    return fail('The task could not be updated.')
  }
}

export async function uploadProtectedDocumentAction(
  formData: FormData,
): Promise<ActionResult<string | number>> {
  const user = await getCurrentAppUser()
  if (!user) return fail('Your session has expired. Please sign in again.')
  const file = formData.get('file')
  const leadId = formData.get('leadId')
  const type = cleanText(formData.get('documentType'), 40)
  const allowedTypes = [
    'passport',
    'emirates-id',
    'visa',
    'proof-of-funds',
    'reservation-form',
    'spa',
    'other',
  ] as const
  if (!(file instanceof File) || file.size === 0) return fail('Choose a file to upload.')
  if (file.size > 15 * 1024 * 1024) return fail('Files must be 15 MB or smaller.')
  if (!allowedTypes.some((value) => value === type)) return fail('Choose a valid document type.')
  if (typeof leadId !== 'string' || !leadId) return fail('Choose a lead for this document.')
  const team = idOf(user.team)
  if (!team) return fail('Your account must belong to a team before uploading.')

  try {
    const payload = await getPayload({ config })
    const bytes = Buffer.from(await file.arrayBuffer())
    const doc = await payload.create({
      collection: 'protected-documents',
      data: {
        title: cleanText(file.name, 160),
        documentType: type as (typeof allowedTypes)[number],
        lead: leadId,
        team: String(team),
        uploadedBy: user.id,
      },
      file: {
        data: bytes,
        mimetype: file.type || 'application/octet-stream',
        name: cleanText(file.name, 160),
        size: file.size,
      },
      depth: 0,
      overrideAccess: false,
      user,
    })
    return { ok: true, data: doc.id }
  } catch {
    return fail('The secure document could not be uploaded.')
  }
}
