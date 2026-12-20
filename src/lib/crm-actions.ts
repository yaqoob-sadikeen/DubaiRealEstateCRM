'use client'

// Client-side wrapper around the CRM Server Actions.
//
// Normal sessions delegate straight to the MySQL-backed Server Actions.
// Demo sessions (one-click role logins on the sign-in screen) have no server
// account, so their changes stay in the browser and are lost on refresh or
// sign-out.

import * as server from '@/app/(frontend)/actions'
import * as archiveServer from '@/app/(frontend)/archive-actions'
import * as calendarServer from '@/app/(frontend)/calendar-actions'
import * as leadListServer from '@/app/(frontend)/lead-list-actions'
import * as complianceServer from '@/app/(frontend)/compliance-actions'
import * as dealServer from '@/app/(frontend)/deal-actions'
import * as emailServer from '@/app/(frontend)/email-actions'
import * as exportServer from '@/app/(frontend)/export-actions'
import * as reportServer from '@/app/(frontend)/report-actions'
import * as portalServer from '@/app/(frontend)/portal-actions'
import * as profileServer from '@/app/(frontend)/profile-actions'
import * as propertyServer from '@/app/(frontend)/property-actions'
import * as mergeServer from '@/app/(frontend)/merge-actions'
import * as sessionServer from '@/app/(frontend)/session-actions'
import * as stageServer from '@/app/(frontend)/stage-actions'
import * as targetServer from '@/app/(frontend)/target-actions'
import * as whatsappServer from '@/app/(frontend)/whatsapp-actions'
import * as followUpServer from '@/app/(frontend)/follow-up-actions'
import * as healthServer from '@/app/(frontend)/health-actions'
import * as scheduleServer from '@/app/(frontend)/schedule-actions'
import * as mentionServer from '@/app/(frontend)/mention-actions'
import type { Lead, TaskItem, TeamMember } from '@/data/mockData'
import { cleanSequence, DEFAULT_SEQUENCE, STOPPED, type FollowUpSequence } from '@/lib/follow-up-sequence'
import { formatDateTime } from '@/lib/dubai-time'
import { movedMessage, tomorrowSameTime } from '@/lib/reschedule'
import type { HealthReport } from '@/lib/system-health'
import { accountingFile, parsePeriod } from '@/lib/accounting-export'
import { emptyKyc, KYC_KEYS, validateIdDetails } from '@/lib/compliance'
import { cleanEmailTemplates, DEFAULT_EMAIL_TEMPLATES, type EmailTemplate } from '@/lib/email-templates'
import type { ArchivedLead, DealItem, KycRecord, LeadDetailData, ViewingItem } from '@/lib/crm-types'
import { commissionFor, DEFAULT_AGENT_SHARE_PCT, DEFAULT_COMMISSION_PCT, payoutLimit } from '@/lib/deals'
import { mergeNoteText, mergeScreenLeads } from '@/lib/lead-merge'
import { cleanTarget } from '@/lib/targets'
import { enqueue, isNetworkError, isOffline, queueOwner, readQueue, removeFromQueue } from '@/lib/offline-queue'
import {
  activityEvent,
  AUTOMATIC_AUTHOR,
  callResult,
  DEFAULT_STAGE_RULES,
  isConversation,
  normalizeStageRules,
  stageAfter,
  stageNoteText,
  type LeadAutomation,
  type StageEvent,
} from '@/lib/stage-rules'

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

const NEEDS_ACCOUNT = 'This needs a real account; demo data stays in this browser.'

// "Move all overdue to tomorrow": the screens pass what they show; real accounts
// send only the ids (the server checks each one), demo logins move them here.
export async function moveOverdueToTomorrow(items: { tasks: TaskItem[]; leads: Lead[] }) {
  if (!demoMode) {
    return scheduleServer.moveOverdueToTomorrowAction({
      taskIds: items.tasks.map((task) => String(task.id)),
      leadIds: items.leads.map((lead) => String(lead.id)),
    })
  }
  const now = new Date()
  const tasks = items.tasks.filter((task) => task.dueAt).map((task) => ({ id: String(task.id), dueAt: tomorrowSameTime(task.dueAt!, now) }))
  const leads = items.leads
    .filter((lead) => lead.nextFollowUpISO)
    .map((lead) => {
      const at = tomorrowSameTime(lead.nextFollowUpISO!, now)
      return { ...lead, nextFollowUpISO: at, nextFollowUp: formatDateTime(at), overdue: false }
    })
  return { ok: true as const, data: { tasks, leads, message: movedMessage(tasks.length, leads.length) } }
}

// Who can be @mentioned on a lead: demo logins already have the whole sample team on screen.
export const mentionableAction: typeof mentionServer.mentionableAction = async (leadId) =>
  demoMode ? { ok: true, data: [] } : mentionServer.mentionableAction(leadId)

// Automatic follow-ups: demo logins keep their changes in this tab.
let demoSequence: FollowUpSequence = { ...DEFAULT_SEQUENCE, since: new Date(0).toISOString() }
const demoStopped = new Set<string>()
export const followUpSetupAction: typeof followUpServer.followUpSetupAction = async () =>
  demoMode
    ? { ok: true, data: { sequence: demoSequence, templates: demoEmailTemplates, emailConnected: false } }
    : followUpServer.followUpSetupAction()
export const saveFollowUpSequenceAction: typeof followUpServer.saveFollowUpSequenceAction = async (input) => {
  if (!demoMode) return followUpServer.saveFollowUpSequenceAction(input)
  const cleaned = cleanSequence(input)
  if (!cleaned.ok) return { ok: false, error: cleaned.error }
  demoSequence = { ...cleaned.sequence, since: demoSequence.since }
  return { ok: true, data: demoSequence }
}
export const stopFollowUpsAction: typeof followUpServer.stopFollowUpsAction = async (leadId, stop) => {
  if (!demoMode) return followUpServer.stopFollowUpsAction(leadId, stop)
  if (stop) demoStopped.add(String(leadId))
  else demoStopped.delete(String(leadId))
  return { ok: true, data: demoStopped.has(String(leadId)) ? [STOPPED] : [] }
}
/** The demo's sequence, for the lead page. */
export const demoFollowUpSequence = () => demoSequence
export const demoFollowUpsDone = (leadId: string | number) => (demoStopped.has(String(leadId)) ? [STOPPED] : [])

// System health: demo logins have no server to check.
export const systemHealthAction: typeof healthServer.systemHealthAction = async () => {
  if (!demoMode) return healthServer.systemHealthAction()
  const report: HealthReport = {
    checkedISO: new Date().toISOString(),
    checks: [
      {
        id: 'demo',
        name: 'Demo login',
        state: 'off',
        summary: 'The demo runs in this browser only, so there is no server to check.',
        fix: 'Sign in with your own admin account to see the real system health.',
      },
    ],
  }
  return { ok: true, data: report }
}

// Signed-in devices: demo logins have no server session.
export const listSessionsAction: typeof sessionServer.listSessionsAction = async () =>
  demoMode ? { ok: true, data: [] } : sessionServer.listSessionsAction()
export const endSessionAction: typeof sessionServer.endSessionAction = async (sessionId, notMe) =>
  demoMode ? { ok: false, error: NEEDS_ACCOUNT } : sessionServer.endSessionAction(sessionId, notMe)
export const endOtherSessionsAction: typeof sessionServer.endOtherSessionsAction = async () =>
  demoMode ? { ok: false, error: NEEDS_ACCOUNT } : sessionServer.endOtherSessionsAction()
export const signOutEverywhereAction: typeof sessionServer.signOutEverywhereAction = async (memberId) =>
  demoMode ? { ok: false, error: NEEDS_ACCOUNT } : sessionServer.signOutEverywhereAction(memberId)

// Email from the CRM: demo logins can't send (no server), so the composer opens
// the email app; template changes stay in this browser.
let demoEmailTemplates: EmailTemplate[] = DEFAULT_EMAIL_TEMPLATES
export const emailComposerAction: typeof emailServer.emailComposerAction = async () =>
  demoMode ? { ok: true, data: { enabled: false, templates: demoEmailTemplates } } : emailServer.emailComposerAction()
export const sendEmailAction: typeof emailServer.sendEmailAction = async (leadId, input) =>
  demoMode ? { ok: false, error: NEEDS_ACCOUNT } : emailServer.sendEmailAction(leadId, input)
export const emailSetupAction: typeof emailServer.emailSetupAction = async () =>
  demoMode
    ? {
        ok: true,
        data: { connected: false, missing: ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD'], from: '', sentThisWeek: 0, templates: demoEmailTemplates },
      }
    : emailServer.emailSetupAction()
export const saveEmailTemplatesAction: typeof emailServer.saveEmailTemplatesAction = async (input) => {
  if (!demoMode) return emailServer.saveEmailTemplatesAction(input)
  const cleaned = cleanEmailTemplates(input)
  if (!cleaned.ok) return { ok: false, error: cleaned.error }
  demoEmailTemplates = cleaned.templates.length ? cleaned.templates : DEFAULT_EMAIL_TEMPLATES
  return { ok: true, data: demoEmailTemplates }
}
export const sendTestEmailAction: typeof emailServer.sendTestEmailAction = async () =>
  demoMode ? { ok: false, error: NEEDS_ACCOUNT } : emailServer.sendTestEmailAction()
export const calendarLinkStatusAction: typeof calendarServer.calendarLinkStatusAction = async () =>
  demoMode ? { ok: true, data: { active: false, createdAt: null, lastReadAt: null } } : calendarServer.calendarLinkStatusAction()
export const createCalendarLinkAction: typeof calendarServer.createCalendarLinkAction = async () =>
  demoMode ? { ok: false, error: NEEDS_ACCOUNT } : calendarServer.createCalendarLinkAction()
export const revokeCalendarLinkAction: typeof calendarServer.revokeCalendarLinkAction = async () =>
  demoMode ? { ok: false, error: NEEDS_ACCOUNT } : calendarServer.revokeCalendarLinkAction()

// Demo data is small and all in the browser: there are no older leads on a server.
export const olderLeadsAction: typeof leadListServer.olderLeadsAction = async (query) =>
  demoMode ? { ok: true, data: { leads: [], total: 0 } } : leadListServer.olderLeadsAction(query)
export const reportLeadsAction: typeof leadListServer.reportLeadsAction = async (fromISO) =>
  demoMode ? { ok: true, data: [] } : leadListServer.reportLeadsAction(fromISO)
export const loadLeadAction: typeof leadListServer.loadLeadAction = async (leadId) => {
  if (!demoMode) return leadListServer.loadLeadAction(leadId)
  const lead = demoLeads.get(String(leadId))
  return lead ? { ok: true, data: lead } : { ok: false, error: 'This lead is not available to you.' }
}

export const refreshCRMDataAction: typeof server.refreshCRMDataAction = async () =>
  demoMode ? { ok: false, error: 'Demo data stays in this browser.' } : server.refreshCRMDataAction()

// The screen keeps its own copy: it adds new items itself after a save.
export const loadLeadDetailAction: typeof server.loadLeadDetailAction = async (leadId) =>
  demoMode
    ? { ok: true, data: { ...structuredClone(demoDetail(leadId)), followUps: demoFollowUpsDone(leadId) } }
    : server.loadLeadDetailAction(leadId)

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

export const archiveLeadAction: typeof server.archiveLeadAction = async (leadId) => {
  if (!demoMode) return server.archiveLeadAction(leadId)
  const lead = demoLeads.get(String(leadId))
  if (lead) demoArchive(lead, null)
  return { ok: true, data: undefined }
}

// Archived demo leads stay in this browser tab, so the Archived list and Restore work.
const demoArchived = new Map<string, { lead: Lead; item: ArchivedLead }>()
const demoArchive = (lead: Lead, mergedInto: string | null) => {
  demoArchived.set(String(lead.id), {
    lead,
    item: {
      id: String(lead.id),
      name: lead.name,
      phone: lead.phone,
      source: lead.source,
      stage: lead.stage,
      agent: lead.agent,
      archivedAtISO: new Date().toISOString(),
      archivedBy: demoUserName,
      mergedInto,
    },
  })
  demoLeads.delete(String(lead.id))
}

export const archiveLeadsAction: typeof archiveServer.archiveLeadsAction = async (leadIds) => {
  if (!demoMode) return archiveServer.archiveLeadsAction(leadIds)
  const done: string[] = []
  for (const id of leadIds) {
    const lead = demoLeads.get(String(id))
    if (!lead) continue
    demoArchive(lead, null)
    done.push(String(id))
  }
  return done.length ? { ok: true, data: done } : { ok: false, error: 'This lead is not available to you.' }
}

export const listArchivedLeadsAction: typeof archiveServer.listArchivedLeadsAction = async () =>
  demoMode
    ? {
        ok: true,
        data: [...demoArchived.values()]
          .map(({ item }) => item)
          .sort((a, b) => b.archivedAtISO.localeCompare(a.archivedAtISO)),
      }
    : archiveServer.listArchivedLeadsAction()

export const restoreLeadAction: typeof archiveServer.restoreLeadAction = async (leadId) => {
  if (!demoMode) return archiveServer.restoreLeadAction(leadId)
  const archived = demoArchived.get(String(leadId))
  if (!archived) return { ok: false, error: 'This lead is not available to you.' }
  if (archived.item.mergedInto) {
    return { ok: false, error: 'This duplicate was merged into another lead, which now holds its history. It cannot be restored.' }
  }
  demoArchived.delete(String(leadId))
  demoLeads.set(String(leadId), archived.lead)
  return { ok: true, data: archived.lead }
}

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

// Automatic stage changes for demo logins: the same rules as the server, applied
// to the leads and viewings the screens show (they share them through syncDemoData).
let demoRules = { ...DEFAULT_STAGE_RULES }
const demoLeads = new Map<string, Lead>()
const demoViewingLeads = new Map<string, string>()

export function syncDemoData(leads: Lead[], viewings: ViewingItem[]) {
  if (!demoMode) return
  demoLeads.clear()
  for (const lead of leads) demoLeads.set(String(lead.id), lead)
  for (const viewing of viewings) demoViewingLeads.set(String(viewing.id), String(viewing.leadId))
}

/** Whether the client took part before, from the demo timeline. */
const demoTalked = (leadId: string) =>
  demoDetail(leadId).activities.some(
    (item) =>
      item.type === 'meeting' ||
      item.type === 'viewing' ||
      (item.type === 'call' && callResult(item.notes) === 'answered') ||
      item.notes.startsWith('Reply:'),
  )

function demoAutomation(leadId: string | number, event: StageEvent): LeadAutomation | undefined {
  const lead = demoLeads.get(String(leadId))
  if (!lead) return undefined
  const automation: LeadAutomation = {}
  const missed = lead.missedCalls ?? 0
  if (event.kind === 'missed-call') automation.missedCalls = missed + 1
  else if (isConversation(event) && missed > 0) automation.missedCalls = 0
  if (isConversation(event)) automation.repliedAt = new Date().toISOString()
  const target = stageAfter(lead, event, demoRules, demoTalked(String(leadId)))
  if (target) {
    const note = {
      id: localId(),
      type: 'note' as const,
      notes: stageNoteText(target, event.reason),
      occurredAt: new Date(Date.now() + 1).toISOString(),
      author: AUTOMATIC_AUTHOR,
    }
    demoDetail(leadId).activities.unshift(note)
    automation.stage = target
    automation.note = note
  }
  demoLeads.set(String(leadId), {
    ...lead,
    ...(automation.stage ? { stage: automation.stage } : {}),
    missedCalls: automation.missedCalls ?? missed,
  })
  return automation
}

export const saveStageRulesAction: typeof stageServer.saveStageRulesAction = async (rules) => {
  if (!demoMode) return stageServer.saveStageRulesAction(rules)
  demoRules = normalizeStageRules(rules)
  return { ok: true, data: demoRules }
}

/** The demo starts with every rule on. */
export const resetDemoStageRules = () => {
  demoRules = { ...DEFAULT_STAGE_RULES }
  return demoRules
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
  const event = activityEvent(type.toLowerCase(), notes)
  return { ok: true, data: { ...activity, automation: event ? demoAutomation(leadId, event) : undefined } }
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

export const scheduleViewingAction: typeof server.scheduleViewingAction = async (input) => {
  if (!demoMode) return server.scheduleViewingAction(input)
  const id = localId()
  demoViewingLeads.set(id, String(input.leadId))
  const automation = demoAutomation(input.leadId, { kind: 'viewing-booked', reason: 'viewing booked' })
  const lead = demoLeads.get(String(input.leadId))
  return {
        ok: true,
        data: {
          viewing: {
            id,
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
          lead: automation?.stage && lead ? lead : null,
        },
      }
}

export const updateViewingAction: typeof server.updateViewingAction = async (id, input) => {
  if (!demoMode) return server.updateViewingAction(id, input)
  const { offer, ...changes } = input
  const leadId = demoViewingLeads.get(String(id))
  const automation =
    changes.status === 'completed' && leadId
      ? demoAutomation(
          leadId,
          offer ? { kind: 'offer', reason: 'viewing done, making an offer' } : { kind: 'viewing-done', reason: 'viewing done' },
        )
      : undefined
  // Only the changed fields; the screen merges them into the viewing it shows.
  return { ok: true, data: { id, ...changes, automation } as ViewingItem & { automation?: LeadAutomation } }
}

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

// The accountant's export, built in the browser from the demo deals.
/** Reports downloads are noted in the audit log; demo logins have none. */
export const recordReportExportAction: typeof reportServer.recordReportExportAction = async (periodLabel, format) => {
  if (!demoMode) return reportServer.recordReportExportAction(periodLabel, format)
  return { ok: true, data: undefined }
}

export const accountingExportAction: typeof exportServer.accountingExportAction = async (periodValue) => {
  if (!demoMode) return exportServer.accountingExportAction(periodValue)
  const period = parsePeriod(periodValue)
  if (!period) return { ok: false, error: 'Choose a month or a year.' }
  return {
    ok: true,
    data: accountingFile([...demoDealStore.values()], period, { preparedBy: demoUserName, covers: 'Demo data' }),
  }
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
    payouts: before?.payouts ?? [],
    kycComplete: before?.kycComplete ?? false,
  }
  demoDealStore.set(deal.id, deal)
  return { ok: true, data: { deal: structuredClone(deal), lead: null, property: null } }
}

export const deleteDealAction: typeof dealServer.deleteDealAction = async (id) => {
  if (!demoMode) return dealServer.deleteDealAction(id)
  if (demoDealStore.get(id)?.payouts.length) {
    return { ok: false, error: 'Commission has been paid to the agent on this deal, so it is kept. Cancel the deal instead.' }
  }
  demoDealStore.delete(id)
  return { ok: true, data: { lead: null } }
}

export const recordPayoutAction: typeof dealServer.recordPayoutAction = async (dealId, input) => {
  if (!demoMode) return dealServer.recordPayoutAction(dealId, input)
  const deal = demoDealStore.get(dealId)
  if (!deal) return { ok: false, error: 'This deal could not be found.' }
  if (deal.stage === 'cancelled') return { ok: false, error: 'This deal was cancelled, so no commission is due.' }
  const amount = Math.round((Number(input.amountAED) || 0) * 100) / 100
  if (!(amount > 0)) return { ok: false, error: 'Enter the amount paid in AED.' }
  const left = payoutLimit(deal)
  if (amount > left + 0.005) {
    return {
      ok: false,
      error: left > 0 ? `That is more than the agent's share still unpaid (AED ${left.toLocaleString('en-US')}).` : "The agent's full share has already been paid.",
    }
  }
  const paidAt = input.paidAt ? new Date(input.paidAt) : new Date()
  if (Number.isNaN(paidAt.getTime())) return { ok: false, error: 'Choose a valid payment date.' }
  deal.payouts = [
    ...deal.payouts,
    { id: localId(), amountAED: amount, paidAt: paidAt.toISOString(), reference: input.reference?.trim().slice(0, 80) ?? '', recordedBy: demoUserName },
  ].sort((a, b) => a.paidAt.localeCompare(b.paidAt))
  return { ok: true, data: structuredClone(deal) }
}

export const deletePayoutAction: typeof dealServer.deletePayoutAction = async (dealId, payoutId) => {
  if (!demoMode) return dealServer.deletePayoutAction(dealId, payoutId)
  const deal = demoDealStore.get(dealId)
  if (!deal) return { ok: false, error: 'This deal could not be found.' }
  deal.payouts = deal.payouts.filter((payout) => payout.id !== payoutId)
  return { ok: true, data: structuredClone(deal) }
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

// --- Merging duplicates and targets ---------------------------------------------

export const mergeLeadsAction: typeof mergeServer.mergeLeadsAction = async (keepId, duplicateId) => {
  if (!demoMode) return mergeServer.mergeLeadsAction(keepId, duplicateId)
  const keep = demoLeads.get(String(keepId))
  const duplicate = demoLeads.get(String(duplicateId))
  if (!keep || !duplicate || keep === duplicate) return { ok: false, error: 'This lead is not available to you.' }
  // The duplicate's deals move too, so either lead's live deal wins the kept one.
  const liveDeal = [...demoDealStore.values()].some(
    (deal) => (deal.leadId === String(keepId) || deal.leadId === String(duplicateId)) && deal.stage !== 'cancelled',
  )
  for (const deal of demoDealStore.values()) {
    if (deal.leadId === String(duplicateId)) Object.assign(deal, { leadId: String(keepId), leadName: keep.name })
  }
  const kept = demoDetail(keepId)
  const moved = demoDetail(duplicateId)
  kept.activities = [
    { id: localId(), type: 'note' as const, notes: mergeNoteText(duplicate), occurredAt: new Date().toISOString(), author: demoUserName },
    ...kept.activities,
    ...moved.activities,
  ].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
  kept.documents = [...kept.documents, ...moved.documents]
  kept.properties = [...kept.properties, ...moved.properties]
  demoDetails.delete(String(duplicateId))
  const lead = mergeScreenLeads(keep, duplicate, liveDeal)
  demoLeads.set(String(keepId), lead)
  demoArchive(duplicate, keep.name)
  return { ok: true, data: { lead } }
}

export const saveTargetsAction: typeof targetServer.saveTargetsAction = async (month, rows) => {
  if (!demoMode) return targetServer.saveTargetsAction(month, rows)
  const saved = []
  for (const row of rows) {
    const values = cleanTarget(row)
    if (typeof values === 'string') return { ok: false, error: values }
    saved.push({ userId: String(row.userId), month, ...values })
  }
  return { ok: true, data: saved }
}
