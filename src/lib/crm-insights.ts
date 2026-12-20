// Numbers and alerts calculated from the real lead and task data, shared by
// the desktop and mobile screens. Everything is in Dubai time.

import type { Lead, Stage, TaskItem, TeamMember } from '@/data/mockData'
import {
  addDaysToKey,
  dubaiDayKey,
  formatDateTime,
  isPast,
  isToday,
  weekStartKey,
} from '@/lib/dubai-time'
import { toAED } from '@/lib/money'
import type { DealItem, MentionItem, ViewingItem } from '@/lib/crm-types'
import { amlReportMissing, overduePayments } from '@/lib/deals'

const OPEN_STAGES: Stage[] = ['New', 'Contacted', 'Qualified', 'Viewing', 'Negotiation']

export const isOpenLead = (lead: Lead) => OPEN_STAGES.includes(lead.stage)

/** Follow-up is today (still to come) or already overdue. */
export const followUpDueToday = (lead: Lead, now = new Date()) =>
  isOpenLead(lead) && Boolean(lead.nextFollowUpISO) && (isToday(lead.nextFollowUpISO, now) || isPast(lead.nextFollowUpISO, now))

export const followUpOverdue = (lead: Lead, now = new Date()) =>
  isOpenLead(lead) && isPast(lead.nextFollowUpISO, now)

const createdBetween = (lead: Lead, startKey: string, endKey: string) => {
  if (!lead.createdAtISO) return false
  const key = dubaiDayKey(new Date(lead.createdAtISO))
  return key >= startKey && key <= endKey
}

/** Percentage change, or null when there's nothing to compare against. */
const change = (current: number, previous: number) =>
  previous === 0 ? null : Math.round(((current - previous) / previous) * 100)

export function dashboardStats(leads: Lead[], now = new Date(), viewings: ViewingItem[] = []) {
  const today = dubaiDayKey(now)
  const weekStart = weekStartKey(today)
  const lastWeekStart = addDaysToKey(weekStart, -7)
  const newThisWeek = leads.filter((lead) => createdBetween(lead, weekStart, today)).length
  const newLastWeek = leads.filter((lead) =>
    createdBetween(lead, lastWeekStart, addDaysToKey(weekStart, -1)),
  ).length
  const dueToday = leads.filter((lead) => followUpDueToday(lead, now))
  const overdue = leads.filter((lead) => followUpOverdue(lead, now))
  const viewing = leads.filter((lead) => lead.stage === 'Viewing')
  const activeViewings = viewings.filter((v) => v.status !== 'cancelled')
  const viewingsThisWeek = activeViewings.filter((v) => {
    const key = dubaiDayKey(new Date(v.scheduledAt))
    return key >= weekStart && key <= addDaysToKey(weekStart, 6)
  }).length
  const viewingsToday = activeViewings.filter((v) => isToday(v.scheduledAt, now)).length
  const negotiating = leads.filter((lead) => lead.stage === 'Negotiation')
  return {
    newThisWeek,
    newWeekChange: change(newThisWeek, newLastWeek),
    dueToday: dueToday.length,
    overdue: overdue.length,
    viewingStage: viewing.length,
    viewingsThisWeek,
    viewingsToday,
    negotiating: negotiating.length,
    negotiatingValueAED: negotiating.reduce((sum, lead) => sum + toAED(lead.budget, lead.currency), 0),
  }
}

/** Leads whose follow-up is due today or overdue, soonest first. */
export const followUpsDue = (leads: Lead[], now = new Date()) =>
  leads
    .filter((lead) => followUpDueToday(lead, now))
    .sort((a, b) => (a.nextFollowUpISO ?? '').localeCompare(b.nextFollowUpISO ?? ''))

/** Leads created in the last `days` days, counted per source. */
export function sourceCounts(leads: Lead[], sources: string[], days = 30, now = new Date()) {
  const since = addDaysToKey(dubaiDayKey(now), -(days - 1))
  const recent = leads.filter((lead) =>
    lead.createdAtISO ? dubaiDayKey(new Date(lead.createdAtISO)) >= since : false,
  )
  return {
    total: recent.length,
    bySource: sources.map((source) => ({
      source,
      count: recent.filter((lead) => lead.source === source).length,
    })),
  }
}

export const stageCounts = (leads: Lead[], stages: Stage[]) =>
  stages.map((stage) => ({ stage, count: leads.filter((lead) => lead.stage === stage).length }))

/** Open leads per active agent, busiest first. */
/** Open leads per person: every active agent, plus managers who own open leads. */
export const agentLoads = (leads: Lead[], members: TeamMember[]) =>
  members
    .filter((member) => member.active)
    .map((member) => ({
      ...member,
      count: leads.filter((lead) => isOpenLead(lead) && String(lead.agentId) === String(member.id))
        .length,
    }))
    .filter((member) => member.role === 'Agent' || member.count > 0)
    .sort((a, b) => b.count - a.count)

/**
 * People a lead can be given to: active managers and agents who work in a team,
 * by name. Admins never own leads. A lead nobody is chosen for stays with the
 * manager or agent who saves it.
 */
export const assignableMembers = (members: TeamMember[]) =>
  members
    .filter((member) => member.active && member.role !== 'Admin' && member.teamId != null)
    .sort((a, b) => a.name.localeCompare(b.name))

/** Dropdown text for an owner: the role for managers and admins, the email when two share a name. */
export const ownerLabel = (member: TeamMember, members: TeamMember[]) => {
  const name =
    members.filter((item) => item.name === member.name).length > 1 ? `${member.name} (${member.email})` : member.name
  return member.role === 'Agent' ? name : `${name} · ${member.role}`
}

// --- Tasks -----------------------------------------------------------------

/** Recomputes each task's section from its due time (Overdue / Today / Upcoming / Completed). */
export function regroupTasks(tasks: TaskItem[], now = new Date()): TaskItem[] {
  return tasks.map((task) => {
    const group: TaskItem['group'] = task.done
      ? 'Completed'
      : !task.dueAt
        ? 'Upcoming'
        : isPast(task.dueAt, now)
          ? 'Overdue'
          : isToday(task.dueAt, now)
            ? 'Today'
            : 'Upcoming'
    return group === task.group ? task : { ...task, group }
  })
}

/** Open tasks per assignee id. */
export const openTasksByAssignee = (tasks: TaskItem[]) => {
  const counts = new Map<string, number>()
  for (const task of tasks) {
    if (task.done || task.assigneeId == null) continue
    const key = String(task.assigneeId)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

// --- Notifications -----------------------------------------------------------

export type Alert = {
  /** Stable per item and day, so "read" survives refreshes. */
  id: string
  kind:
    | 'overdue-followup'
    | 'followup-today'
    | 'overdue-task'
    | 'task-today'
    | 'viewing-today'
    | 'viewing-result'
    | 'payment-overdue'
    | 'aml-report'
    | 'mention'
  title: string
  detail: string
  when: string
  leadId?: string | number | null
}

/** Real reminders built from the current data. */
export function buildAlerts(
  leads: Lead[],
  tasks: TaskItem[],
  now = new Date(),
  viewings: ViewingItem[] = [],
  deals: DealItem[] = [],
  mentions: MentionItem[] = [],
): Alert[] {
  const today = dubaiDayKey(now)
  const alerts: Alert[] = []
  for (const mention of mentions) {
    alerts.push({
      id: `mention:${mention.id}`,
      kind: 'mention',
      title: `${mention.by} mentioned you`,
      detail: `${mention.leadName}: “${mention.excerpt}”`,
      when: formatDateTime(mention.atISO),
      leadId: mention.leadId,
    })
  }
  for (const lead of leads) {
    if (!isOpenLead(lead) || !lead.nextFollowUpISO) continue
    if (isPast(lead.nextFollowUpISO, now)) {
      alerts.push({
        id: `followup-overdue:${lead.id}:${lead.nextFollowUpISO}`,
        kind: 'overdue-followup',
        title: 'Follow-up overdue',
        detail: `Follow up with ${lead.name}`,
        when: formatDateTime(lead.nextFollowUpISO),
        leadId: lead.id,
      })
    } else if (isToday(lead.nextFollowUpISO, now)) {
      alerts.push({
        id: `followup-today:${lead.id}:${lead.nextFollowUpISO}`,
        kind: 'followup-today',
        title: 'Follow-up due today',
        detail: `Follow up with ${lead.name}`,
        when: formatDateTime(lead.nextFollowUpISO),
        leadId: lead.id,
      })
    }
  }
  for (const task of tasks) {
    if (task.done || !task.dueAt) continue
    if (isPast(task.dueAt, now)) {
      alerts.push({
        id: `task-overdue:${task.id}:${task.dueAt}`,
        kind: 'overdue-task',
        title: 'Task overdue',
        detail: task.lead !== 'General' ? `${task.title} · ${task.lead}` : task.title,
        when: formatDateTime(task.dueAt),
        leadId: task.leadId,
      })
    } else if (isToday(task.dueAt, now)) {
      alerts.push({
        id: `task-today:${task.id}:${task.dueAt}`,
        kind: 'task-today',
        title: 'Task due today',
        detail: task.lead !== 'General' ? `${task.title} · ${task.lead}` : task.title,
        when: formatDateTime(task.dueAt),
        leadId: task.leadId,
      })
    }
  }
  for (const viewing of viewings) {
    if (viewing.status !== 'scheduled') continue
    const place = viewing.propertyTitle || viewing.location
    if (isPast(viewing.scheduledAt, now)) {
      alerts.push({
        id: `viewing-result:${viewing.id}`,
        kind: 'viewing-result',
        title: 'Viewing result needed',
        detail: `How did ${viewing.leadName}’s viewing go? (${place})`,
        when: formatDateTime(viewing.scheduledAt),
        leadId: viewing.leadId,
      })
    } else if (isToday(viewing.scheduledAt, now)) {
      alerts.push({
        id: `viewing-today:${viewing.id}:${viewing.scheduledAt}`,
        kind: 'viewing-today',
        title: 'Viewing today',
        detail: `${viewing.leadName} · ${place}`,
        when: formatDateTime(viewing.scheduledAt),
        leadId: viewing.leadId,
      })
    }
  }
  for (const deal of deals) {
    for (const payment of overduePayments(deal, now)) {
      alerts.push({
        id: `payment-overdue:${payment.id}:${payment.dueAt}`,
        kind: 'payment-overdue',
        title: 'Client payment overdue',
        detail: `${payment.label} · ${deal.leadName} (${deal.title})`,
        when: formatDateTime(payment.dueAt),
        leadId: deal.leadId,
      })
    }
    if (amlReportMissing(deal)) {
      alerts.push({
        id: `aml-report:${deal.id}`,
        kind: 'aml-report',
        title: 'goAML report to record',
        detail: `${deal.title} · ${deal.leadName}: cash or virtual-asset payment`,
        when: 'Compliance',
        leadId: deal.leadId,
      })
    }
  }
  const order: Alert['kind'][] = [
    'mention',
    'overdue-followup',
    'overdue-task',
    'viewing-result',
    'payment-overdue',
    'aml-report',
    'viewing-today',
    'followup-today',
    'task-today',
  ]
  return alerts.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
}

const READ_KEY = 'svish-read-alerts'

/** Ids of alerts this person has already read (kept on the device). */
export function readAlertIds(userKey: string): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const stored = JSON.parse(localStorage.getItem(`${READ_KEY}:${userKey}`) || '[]')
    return new Set(Array.isArray(stored) ? stored.map(String) : [])
  } catch {
    return new Set()
  }
}

export function saveReadAlertIds(userKey: string, ids: Set<string>) {
  try {
    // Keep the list small: only the most recent few hundred ids.
    localStorage.setItem(`${READ_KEY}:${userKey}`, JSON.stringify([...ids].slice(-300)))
  } catch {
    // Storage full or blocked: reading state just won't persist.
  }
}

const DELETED_KEY = 'svish-deleted-alerts'

/**
 * Ids of notifications this person deleted (swiped away), kept on the device.
 * Ids carry the due time, so a rescheduled reminder comes back as a new one.
 */
export function deletedAlertIds(userKey: string): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const stored = JSON.parse(localStorage.getItem(`${DELETED_KEY}:${userKey}`) || '[]')
    return new Set(Array.isArray(stored) ? stored.map(String) : [])
  } catch {
    return new Set()
  }
}

export function saveDeletedAlertIds(userKey: string, ids: Set<string>) {
  try {
    localStorage.setItem(`${DELETED_KEY}:${userKey}`, JSON.stringify([...ids].slice(-300)))
  } catch {
    // Storage full or blocked: the notification just comes back next visit.
  }
}

// --- Calendar ----------------------------------------------------------------

export type CalendarItem = {
  id: string
  kind: 'followup' | 'task' | 'viewing'
  title: string
  subtitle: string
  at: string
  dayKey: string
  done?: boolean
  leadId?: string | number | null
  /** Whose it is: the lead's owner, the task's assignee or the viewing's agent. */
  ownerId?: string | number | null
}

/** Follow-ups and tasks as dated calendar entries. */
export function calendarItems(leads: Lead[], tasks: TaskItem[], viewings: ViewingItem[] = []): CalendarItem[] {
  const items: CalendarItem[] = []
  for (const lead of leads) {
    if (!lead.nextFollowUpISO || !isOpenLead(lead)) continue
    items.push({
      id: `followup:${lead.id}`,
      kind: 'followup',
      title: `Follow up with ${lead.name}`,
      subtitle: `${lead.stage} · ${lead.phone}`,
      at: lead.nextFollowUpISO,
      dayKey: dubaiDayKey(new Date(lead.nextFollowUpISO)),
      leadId: lead.id,
      ownerId: lead.agentId ?? null,
    })
  }
  for (const task of tasks) {
    if (!task.dueAt) continue
    items.push({
      id: `task:${task.id}`,
      kind: 'task',
      title: task.title,
      subtitle: task.lead,
      at: task.dueAt,
      dayKey: dubaiDayKey(new Date(task.dueAt)),
      done: task.done,
      leadId: task.leadId,
      ownerId: task.assigneeId ?? null,
    })
  }
  for (const viewing of viewings) {
    if (viewing.status === 'cancelled') continue
    items.push({
      id: `viewing:${viewing.id}`,
      kind: 'viewing',
      title: `Viewing · ${viewing.leadName}`,
      subtitle: viewing.propertyTitle || viewing.location,
      at: viewing.scheduledAt,
      dayKey: dubaiDayKey(new Date(viewing.scheduledAt)),
      done: viewing.status !== 'scheduled',
      leadId: viewing.leadId,
      ownerId: viewing.agentId || null,
    })
  }
  return items.sort((a, b) => a.at.localeCompare(b.at))
}

/** The Monday-first grid of day keys covering a month ("2026-12"). */
export function monthGrid(month: string) {
  const first = `${month}-01`
  const start = weekStartKey(first)
  const days: string[] = []
  for (let i = 0; i < 42; i++) days.push(addDaysToKey(start, i))
  // Drop a trailing week that's entirely next month.
  return days.slice(35, 42).every((key) => key.slice(0, 7) !== month) ? days.slice(0, 35) : days
}

export const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1 + by, 1))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

export const monthLabel = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  )
}

/** Day keys from `days` ago until today. */
export const lastDays = (days: number, now = new Date()) => {
  const today = dubaiDayKey(now)
  return Array.from({ length: days }, (_, i) => addDaysToKey(today, i - days + 1))
}

