'use client'

// Client-side wrapper around the CRM Server Actions.
//
// Normal sessions delegate straight to the MySQL-backed Server Actions.
// Demo sessions (one-click role logins on the sign-in screen) have no server
// account, so their changes stay in the browser and are lost on refresh or
// sign-out.

import * as server from '@/app/(frontend)/actions'
import type { TeamMember } from '@/data/mockData'
import type { LeadDetailData, ViewingItem } from '@/lib/crm-types'

let demoMode = false
let demoUserName = 'You'

export const setDemoMode = (enabled: boolean, userName = 'You') => {
  demoMode = enabled
  demoUserName = userName
}

const localId = () => `demo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000).toISOString()

// Demo lead histories live only in this browser tab.
const demoDetails = new Map<string, LeadDetailData>()
const demoDetail = (leadId: string | number): LeadDetailData => {
  const key = String(leadId)
  let detail = demoDetails.get(key)
  if (!detail) {
    detail = {
      activities: [
        {
          id: localId(),
          type: 'call',
          notes: 'Sample call: discussed 2BR options and payment plans.',
          occurredAt: hoursAgo(5),
          author: 'Demo agent',
        },
        {
          id: localId(),
          type: 'whatsapp',
          notes: 'Sample message: shared a brochure.',
          occurredAt: hoursAgo(28),
          author: 'Demo agent',
        },
      ],
      notes: [],
      documents: [],
      properties: [],
      canViewDocuments: true,
    }
    demoDetails.set(key, detail)
  }
  return detail
}

export const refreshCRMDataAction: typeof server.refreshCRMDataAction = async () =>
  demoMode ? { ok: false, error: 'Demo data stays in this browser.' } : server.refreshCRMDataAction()

// The screen keeps its own copy: it adds new items itself after a save.
export const loadLeadDetailAction: typeof server.loadLeadDetailAction = async (leadId) =>
  demoMode ? { ok: true, data: structuredClone(demoDetail(leadId)) } : server.loadLeadDetailAction(leadId)

export const saveLeadAction: typeof server.saveLeadAction = async (lead) =>
  demoMode
    ? {
        ok: true,
        data: {
          ...lead,
          id: typeof lead.id === 'string' && lead.id.startsWith('new-') ? localId() : lead.id,
        },
      }
    : server.saveLeadAction(lead)

export const archiveLeadAction: typeof server.archiveLeadAction = async (leadId) =>
  demoMode ? { ok: true, data: undefined } : server.archiveLeadAction(leadId)

export const importLeadsAction: typeof server.importLeadsAction = async (rows) =>
  demoMode
    ? { ok: false, error: 'Importing needs a real account; demo data stays in this browser.' }
    : server.importLeadsAction(rows)

export const saveLeadPropertyAction: typeof server.saveLeadPropertyAction = async (leadId, input) => {
  if (!demoMode) return server.saveLeadPropertyAction(leadId, input)
  if (!input.name.trim()) return { ok: false, error: 'Enter the property or project name.' }
  const property = {
    id: input.id ?? localId(),
    name: input.name.trim(),
    detail: input.detail?.trim() ?? '',
    price: input.price?.trim() ?? '',
  }
  const detail = demoDetail(leadId)
  detail.properties = input.id
    ? detail.properties.map((item) => (item.id === input.id ? property : item))
    : [...detail.properties, property]
  return { ok: true, data: property }
}

export const deleteLeadPropertyAction: typeof server.deleteLeadPropertyAction = async (
  leadId,
  propertyId,
) => {
  if (!demoMode) return server.deleteLeadPropertyAction(leadId, propertyId)
  const detail = demoDetail(leadId)
  detail.properties = detail.properties.filter((item) => item.id !== propertyId)
  return { ok: true, data: undefined }
}

export const savePrivateNoteAction: typeof server.savePrivateNoteAction = async (leadId, body) => {
  if (!demoMode) return server.savePrivateNoteAction(leadId, body)
  if (!body.trim()) return { ok: false, error: 'Enter a private note before saving.' }
  const note = { id: localId(), body: body.trim(), createdAt: new Date().toISOString() }
  demoDetail(leadId).notes.unshift(note)
  return { ok: true, data: note }
}

export const saveActivityAction: typeof server.saveActivityAction = async (
  leadId,
  type,
  notes,
  nextFollowUp,
  occurredAt,
) => {
  if (!demoMode) return server.saveActivityAction(leadId, type, notes, nextFollowUp, occurredAt)
  if (!notes.trim()) return { ok: false, error: 'Add notes before saving the activity.' }
  const activity = {
    id: localId(),
    type: type.toLowerCase() as LeadDetailData['activities'][number]['type'],
    notes: notes.trim(),
    occurredAt: occurredAt || new Date().toISOString(),
    author: demoUserName,
  }
  demoDetail(leadId).activities.unshift(activity)
  return { ok: true, data: activity }
}

export const saveTaskAction: typeof server.saveTaskAction = async (...args) =>
  demoMode ? { ok: true, data: localId() } : server.saveTaskAction(...args)

export const setTaskStatusAction: typeof server.setTaskStatusAction = async (...args) =>
  demoMode ? { ok: true, data: undefined } : server.setTaskStatusAction(...args)

export const updateTaskAction: typeof server.updateTaskAction = async (...args) =>
  demoMode ? { ok: true, data: undefined } : server.updateTaskAction(...args)

export const deleteTaskAction: typeof server.deleteTaskAction = async (taskId) =>
  demoMode ? { ok: true, data: undefined } : server.deleteTaskAction(taskId)

export const uploadProtectedDocumentAction: typeof server.uploadProtectedDocumentAction = async (
  formData,
) => {
  if (!demoMode) return server.uploadProtectedDocumentAction(formData)
  const file = formData.get('file')
  const leadId = String(formData.get('leadId') ?? '')
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: 'Choose a file to upload.' }
  const document = {
    id: localId(),
    title: file.name,
    documentType: String(formData.get('documentType') ?? 'other'),
    fileSize: file.size,
    createdAt: new Date().toISOString(),
    uploadedBy: demoUserName,
  }
  demoDetail(leadId).documents.unshift(document)
  return { ok: true, data: document }
}

export const addStaffAction: typeof server.addStaffAction = async (name, email, role) =>
  demoMode
    ? {
        ok: true,
        data: {
          id: localId(),
          name,
          email,
          role,
          initials: name
            .split(' ')
            .map((part) => part[0])
            .slice(0, 2)
            .join(''),
          languages: ['English'],
          active: true,
          openLeads: 0,
        },
      }
    : server.addStaffAction(name, email, role)

export const updateStaffAction: typeof server.updateStaffAction = async (id, role, active) =>
  demoMode
    ? // Only the changed fields; the screen merges them into the existing card.
      { ok: true, data: { id, role, active } as TeamMember }
    : server.updateStaffAction(id, role, active)

export const loadAuditLogAction: typeof server.loadAuditLogAction = async (input) =>
  demoMode ? { ok: true, data: { items: [], next: null } } : server.loadAuditLogAction(input)

// --- Phase 2 -------------------------------------------------------------------

export const findDuplicatesAction: typeof server.findDuplicatesAction = async (input) =>
  demoMode ? { ok: true, data: [] } : server.findDuplicatesAction(input)

export const savePropertyAction: typeof server.savePropertyAction = async (input) =>
  demoMode
    ? {
        ok: true,
        data: {
          developer: '',
          project: '',
          propertyType: 'apartment',
          bedrooms: 1,
          bathrooms: null,
          sizeSqft: null,
          market: 'ready',
          status: 'available',
          handover: '',
          paymentPlan: '',
          permitNumber: '',
          description: '',
          ...input,
          id: input.id ?? localId(),
          createdById: null,
          createdBy: demoUserName,
        },
      }
    : server.savePropertyAction(input)

export const deletePropertyAction: typeof server.deletePropertyAction = async (id) =>
  demoMode ? { ok: true, data: undefined } : server.deletePropertyAction(id)

export const scheduleViewingAction: typeof server.scheduleViewingAction = async (input) =>
  demoMode
    ? {
        ok: true,
        data: {
          viewing: {
            id: localId(),
            leadId: String(input.leadId),
            leadName: '',
            propertyId: input.propertyId ?? null,
            propertyTitle: '',
            location: input.location ?? '',
            scheduledAt: input.scheduledAt,
            agentId: '',
            agentName: demoUserName,
            status: 'scheduled',
            outcome: '',
          },
          lead: null,
        },
      }
    : server.scheduleViewingAction(input)

export const updateViewingAction: typeof server.updateViewingAction = async (id, input) =>
  demoMode
    ? // Only the changed fields; the screen merges them into the viewing it shows.
      { ok: true, data: { id, ...input } as ViewingItem }
    : server.updateViewingAction(id, input)

export const saveTemplatesAction: typeof server.saveTemplatesAction = async (input) =>
  demoMode
    ? { ok: true, data: input.map((item, index) => ({ id: `demo-template-${index}`, ...item })) }
    : server.saveTemplatesAction(input)

export const setAssignmentModeAction: typeof server.setAssignmentModeAction = async (teamId, mode) =>
  demoMode ? { ok: true, data: undefined } : server.setAssignmentModeAction(teamId, mode)

const needsAccount = { ok: false as const, error: 'Lead capture needs a real account; demo data stays in this browser.' }

export const listIntegrationKeysAction: typeof server.listIntegrationKeysAction = async () =>
  demoMode ? { ok: true, data: [] } : server.listIntegrationKeysAction()

export const createIntegrationKeyAction: typeof server.createIntegrationKeyAction = async (input) =>
  demoMode ? needsAccount : server.createIntegrationKeyAction(input)

export const revokeIntegrationKeyAction: typeof server.revokeIntegrationKeyAction = async (id) =>
  demoMode ? needsAccount : server.revokeIntegrationKeyAction(id)
