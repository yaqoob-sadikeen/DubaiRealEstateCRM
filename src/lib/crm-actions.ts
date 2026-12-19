'use client'

// Client-side wrapper around the CRM Server Actions.
//
// Normal sessions delegate straight to the MySQL-backed Server Actions.
// Demo sessions (one-click role logins on the sign-in screen) have no server
// account, so their changes stay in the browser and are lost on refresh or
// sign-out.

import * as server from '@/app/(frontend)/actions'
import * as complianceServer from '@/app/(frontend)/compliance-actions'
import * as dealServer from '@/app/(frontend)/deal-actions'
import * as portalServer from '@/app/(frontend)/portal-actions'
import * as profileServer from '@/app/(frontend)/profile-actions'
import * as propertyServer from '@/app/(frontend)/property-actions'
import * as whatsappServer from '@/app/(frontend)/whatsapp-actions'
import type { TeamMember } from '@/data/mockData'
import { emptyKyc, KYC_KEYS, validateIdDetails } from '@/lib/compliance'
import type { DealItem, KycRecord, LeadDetailData, ViewingItem } from '@/lib/crm-types'
import { commissionFor, DEFAULT_AGENT_SHARE_PCT, DEFAULT_COMMISSION_PCT } from '@/lib/deals'
import { enqueue, isNetworkError, isOffline, queueOwner, readQueue, removeFromQueue } from '@/lib/offline-queue'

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
      documents: [],
      properties: [],
      canViewDocuments: true,
      kyc: emptyKyc(),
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

export const importLeadsAction: typeof server.importLeadsAction = async (rows, managerId) =>
  demoMode
    ? { ok: false, error: 'Importing needs a real account; demo data stays in this browser.' }
    : server.importLeadsAction(rows, managerId)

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

export const saveActivityAction: typeof server.saveActivityAction = async (
  leadId,
  type,
  notes,
  nextFollowUp,
  occurredAt,
) => {
  if (!demoMode) {
    // No connection: keep it on this device and send it when the connection is back.
    const queue = () => {
      if (!notes.trim()) return { ok: false as const, error: 'Add notes before saving the activity.' }
      const when = occurredAt || new Date().toISOString()
      const item = enqueue({
        kind: 'activity',
        label: `${type} note`,
        leadId,
        type,
        notes,
        nextFollowUp: nextFollowUp ?? null,
        occurredAt: when,
      })
      return {
        ok: true as const,
        data: {
          id: item.id,
          type: type.toLowerCase() as LeadDetailData['activities'][number]['type'],
          notes: notes.trim(),
          occurredAt: when,
          author: 'Waiting to sync',
        },
      }
    }
    if (queueOwner() && isOffline()) return queue()
    try {
      return await server.saveActivityAction(leadId, type, notes, nextFollowUp, occurredAt)
    } catch (error) {
      if (queueOwner() && isNetworkError(error)) return queue()
      throw error
    }
  }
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

export const setTaskStatusAction: typeof server.setTaskStatusAction = async (taskId, done) => {
  if (demoMode) return { ok: true, data: undefined }
  const queue = () => {
    enqueue({ kind: 'task-status', label: done ? 'Task completed' : 'Task reopened', taskId, done })
    return { ok: true as const, data: undefined }
  }
  if (queueOwner() && isOffline()) return queue()
  try {
    return await server.setTaskStatusAction(taskId, done)
  } catch (error) {
    if (queueOwner() && isNetworkError(error)) return queue()
    throw error
  }
}

/**
 * Sends changes made offline, oldest first. Stops at the first connection
 * failure; a change the server refuses is dropped and reported.
 */
export async function syncOfflineQueue(): Promise<{ synced: number; failed: string[]; remaining: number }> {
  let synced = 0
  const failed: string[] = []
  for (const item of readQueue()) {
    try {
      const result =
        item.kind === 'activity'
          ? await server.saveActivityAction(item.leadId, item.type, item.notes, item.nextFollowUp, item.occurredAt)
          : await server.setTaskStatusAction(item.taskId, item.done)
      removeFromQueue(item.id)
      if (result.ok) synced++
      else failed.push(`${item.label}: ${result.error}`)
    } catch (error) {
      if (isNetworkError(error)) break
      removeFromQueue(item.id)
      failed.push(`${item.label}: could not be saved`)
    }
  }
  return { synced, failed, remaining: readQueue().length }
}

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

/** Demo teams are named after their manager's id, so no lookup is needed. */
export const demoTeamOf = (managerId: string | number) => `demo-team-${managerId}`

export const addStaffAction: typeof server.addStaffAction = async (name, email, role, managerId) => {
  if (!demoMode) return server.addStaffAction(name, email, role, managerId)
  const id = localId()
  return {
    ok: true,
    data: {
      id,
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
      teamId: role === 'Manager' ? demoTeamOf(id) : role === 'Agent' && managerId ? demoTeamOf(managerId) : null,
    },
  }
}

export const updateStaffAction: typeof server.updateStaffAction = async (id, role, active) =>
  demoMode
    ? // Only the changed fields; the screen merges them into the existing card.
      { ok: true, data: { id, role, active, ...(role === 'Manager' ? { teamId: demoTeamOf(id) } : {}) } as TeamMember }
    : server.updateStaffAction(id, role, active)

export const setAgentManagerAction: typeof server.setAgentManagerAction = async (agentId, managerId) =>
  demoMode
    ? { ok: true, data: { id: agentId, teamId: managerId ? demoTeamOf(managerId) : null } as TeamMember }
    : server.setAgentManagerAction(agentId, managerId)

export const loadAuditLogAction: typeof server.loadAuditLogAction = async (input) =>
  demoMode ? { ok: true, data: { items: [], next: null } } : server.loadAuditLogAction(input)

// --- Phase 2 -------------------------------------------------------------------

export const findDuplicatesAction: typeof server.findDuplicatesAction = async (input) =>
  demoMode ? { ok: true, data: [] } : server.findDuplicatesAction(input)

export const savePropertyAction: typeof server.savePropertyAction = async (input) =>
  demoMode && (input.publishPropertyFinder || input.publishBayut) && !input.permitNumber?.trim()
    ? { ok: false, error: 'Add the DLD / Trakheesi permit number before listing the property on the portals.' }
    : demoMode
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
          publishPropertyFinder: false,
          publishBayut: false,
          photos: [],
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

// --- Phase 3 -------------------------------------------------------------------

// Demo deals live in this browser tab (seeded by the screen at demo sign-in).
const demoDealStore = new Map<string, DealItem>()
export const seedDemoDeals = (deals: DealItem[]) => {
  demoDealStore.clear()
  for (const deal of deals) demoDealStore.set(deal.id, structuredClone(deal))
}

export const saveDealAction: typeof dealServer.saveDealAction = async (input) => {
  if (!demoMode) return dealServer.saveDealAction(input)
  if (!input.title.trim()) return { ok: false, error: 'Enter a title for the deal, e.g. the unit.' }
  if (!(input.priceAED > 0)) return { ok: false, error: 'Enter the price in AED.' }
  const dealType = input.dealType as DealItem['dealType']
  const stage = (input.stage || 'reserved') as DealItem['stage']
  if (stage === 'cancelled' && !input.cancelReason?.trim()) return { ok: false, error: 'Say why the deal was cancelled.' }
  const before = input.id ? demoDealStore.get(input.id) : undefined
  const commissionPct = input.commissionPct ?? before?.commissionPct ?? DEFAULT_COMMISSION_PCT[dealType]
  const closing = stage === 'completed' || stage === 'cancelled'
  const deal: DealItem = {
    id: before?.id ?? localId(),
    leadId: String(input.leadId),
    leadName: before?.leadName ?? '',
    propertyId: input.propertyId ?? null,
    propertyTitle: before?.propertyId === input.propertyId ? (before?.propertyTitle ?? '') : '',
    title: input.title.trim(),
    dealType,
    stage,
    priceAED: input.priceAED,
    commissionPct,
    commissionAED: commissionFor(input.priceAED, commissionPct),
    agentSharePct: input.agentSharePct ?? before?.agentSharePct ?? DEFAULT_AGENT_SHARE_PCT,
    commissionReceivedAED: input.commissionReceivedAED ?? before?.commissionReceivedAED ?? 0,
    paymentMethod: (input.paymentMethod || null) as DealItem['paymentMethod'],
    cashAmountAED: input.cashAmountAED ?? null,
    amlReportRef: input.amlReportRef?.trim() ?? '',
    agentId: input.agentId ?? before?.agentId ?? '',
    agentName: before?.agentName ?? demoUserName,
    teamId: '',
    expectedCloseAt: input.expectedCloseAt ?? null,
    closedAt: closing ? (before?.stage === stage ? before.closedAt : new Date().toISOString()) : null,
    cancelReason: stage === 'cancelled' ? (input.cancelReason?.trim() ?? '') : '',
    notes: input.notes?.trim() ?? '',
    createdAt: before?.createdAt ?? new Date().toISOString(),
    payments: before?.payments ?? [],
    kycComplete: before?.kycComplete ?? false,
  }
  demoDealStore.set(deal.id, deal)
  return { ok: true, data: { deal: structuredClone(deal), lead: null, property: null } }
}

export const deleteDealAction: typeof dealServer.deleteDealAction = async (id) => {
  if (!demoMode) return dealServer.deleteDealAction(id)
  demoDealStore.delete(id)
  return { ok: true, data: { lead: null } }
}

export const saveDealPaymentAction: typeof dealServer.saveDealPaymentAction = async (dealId, input) => {
  if (!demoMode) return dealServer.saveDealPaymentAction(dealId, input)
  const deal = demoDealStore.get(dealId)
  if (!deal) return { ok: false, error: 'This deal could not be found.' }
  if (!input.label.trim()) return { ok: false, error: 'Say what the payment is for, e.g. "Booking deposit 10%".' }
  if (!(input.amountAED > 0)) return { ok: false, error: 'Enter the amount in AED.' }
  const status = input.status === 'received' ? 'received' : 'pending'
  const previous = deal.payments.find((payment) => payment.id === input.id)
  const payment = {
    id: input.id ?? localId(),
    label: input.label.trim(),
    amountAED: input.amountAED,
    dueAt: input.dueAt ?? null,
    status,
    receivedAt: status === 'received' ? (previous?.receivedAt ?? new Date().toISOString()) : null,
    reference: input.reference?.trim() ?? '',
  } as const
  deal.payments = previous
    ? deal.payments.map((item) => (item.id === payment.id ? payment : item))
    : [...deal.payments, payment]
  return { ok: true, data: structuredClone(deal) }
}

export const deleteDealPaymentAction: typeof dealServer.deleteDealPaymentAction = async (dealId, paymentId) => {
  if (!demoMode) return dealServer.deleteDealPaymentAction(dealId, paymentId)
  const deal = demoDealStore.get(dealId)
  if (!deal) return { ok: false, error: 'This deal could not be found.' }
  deal.payments = deal.payments.filter((payment) => payment.id !== paymentId)
  return { ok: true, data: structuredClone(deal) }
}

export const saveKycAction: typeof complianceServer.saveKycAction = async (leadId, input) => {
  if (!demoMode) return complianceServer.saveKycAction(leadId, input)
  const id = input.id ? validateIdDetails(input.id, ['emirates-id', 'passport', 'id-card']) : null
  if (id && !id.ok) return { ok: false, error: id.error }
  const detail = demoDetail(leadId)
  const { idType, idNumber, idExpiry, dateOfBirth, idNationality } = detail.kyc
  const now = new Date().toISOString()
  const checks: KycRecord['checks'] = {}
  for (const key of KYC_KEYS) {
    if (input.checks.includes(key)) checks[key] = detail.kyc.checks[key] ?? { at: now, by: demoUserName }
  }
  detail.kyc = {
    checks,
    riskLevel: (input.riskLevel || null) as KycRecord['riskLevel'],
    sourceOfFunds: input.sourceOfFunds.trim(),
    pepMatch: input.pepMatch,
    sanctionsMatch: input.sanctionsMatch,
    ...(id?.ok ? id.data : { idType, idNumber, idExpiry, dateOfBirth, idNationality }),
    updatedAt: now,
    updatedBy: demoUserName,
  }
  return { ok: true, data: structuredClone(detail.kyc) }
}

const photosNeedAccount = { ok: false as const, error: 'Photos need a real account; demo data stays in this browser.' }

export const uploadPropertyPhotoAction: typeof propertyServer.uploadPropertyPhotoAction = async (formData) =>
  demoMode ? photosNeedAccount : propertyServer.uploadPropertyPhotoAction(formData)

export const deletePropertyPhotoAction: typeof propertyServer.deletePropertyPhotoAction = async (id) =>
  demoMode ? photosNeedAccount : propertyServer.deletePropertyPhotoAction(id)

export const setCoverPhotoAction: typeof propertyServer.setCoverPhotoAction = async (id) =>
  demoMode ? photosNeedAccount : propertyServer.setCoverPhotoAction(id)

// Demo profile pictures stay in this browser tab (an object URL, gone on refresh).
const demoAvatars = new Map<string, string>()

export const uploadAvatarAction: typeof profileServer.uploadAvatarAction = async (formData) => {
  if (!demoMode) return profileServer.uploadAvatarAction(formData)
  const memberId = String(formData.get('memberId') ?? '')
  const file = formData.get('file')
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: 'Choose a photo.' }
  const old = demoAvatars.get(memberId)
  if (old) URL.revokeObjectURL(old)
  const avatarUrl = URL.createObjectURL(file)
  demoAvatars.set(memberId, avatarUrl)
  return { ok: true, data: { avatarUrl } }
}

export const removeAvatarAction: typeof profileServer.removeAvatarAction = async (memberId) => {
  if (!demoMode) return profileServer.removeAvatarAction(memberId)
  const old = demoAvatars.get(String(memberId))
  if (old) URL.revokeObjectURL(old)
  demoAvatars.delete(String(memberId))
  return { ok: true, data: { avatarUrl: null } }
}

// --- Portal listings and WhatsApp sending ----------------------------------------

export const listPortalFeedsAction: typeof portalServer.listPortalFeedsAction = async () =>
  demoMode
    ? {
        ok: true,
        data: (['property-finder', 'bayut'] as const).map((portal) => ({
          portal,
          label: portal === 'bayut' ? 'Bayut & dubizzle' : 'Property Finder',
          tokenPrefix: null,
          createdAt: null,
          lastReadAt: null,
          listed: [],
          waiting: [],
        })),
      }
    : portalServer.listPortalFeedsAction()

const portalsNeedAccount = { ok: false as const, error: 'Portal links need a real account; demo data stays in this browser.' }

export const createPortalFeedAction: typeof portalServer.createPortalFeedAction = async (portal) =>
  demoMode ? portalsNeedAccount : portalServer.createPortalFeedAction(portal)

export const revokePortalFeedAction: typeof portalServer.revokePortalFeedAction = async (portal) =>
  demoMode ? portalsNeedAccount : portalServer.revokePortalFeedAction(portal)

// Demo logins have no WhatsApp Business number: the composer just opens WhatsApp.
export const loadWhatsAppThreadAction: typeof whatsappServer.loadWhatsAppThreadAction = async (leadId) =>
  demoMode
    ? { ok: true, data: { enabled: false, windowOpen: false, openingTemplate: null, messages: [] } }
    : whatsappServer.loadWhatsAppThreadAction(leadId)

export const sendWhatsAppAction: typeof whatsappServer.sendWhatsAppAction = async (leadId, text) =>
  demoMode
    ? { ok: false, error: 'Sending from the CRM needs a real account. Use “Open WhatsApp”.' }
    : whatsappServer.sendWhatsAppAction(leadId, text)

export const whatsappSetupAction: typeof whatsappServer.whatsappSetupAction = async () =>
  demoMode
    ? {
        ok: true,
        data: { connected: false, missing: [], openingTemplate: null, sentThisWeek: 0, repliesThisWeek: 0, unmatchedThisWeek: 0 },
      }
    : whatsappServer.whatsappSetupAction()
