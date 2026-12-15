// "My day" on the phone's home screen: what is overdue, today's agenda in time
// order, and new leads nobody has contacted yet. Pure (client-safe, unit-tested).

import type { Lead, TaskItem } from '@/data/mockData'
import type { ViewingItem } from '@/lib/crm-types'
import { followUpOverdue, isOpenLead } from '@/lib/crm-insights'
import { isPast, isToday } from '@/lib/dubai-time'

export type DayEntry = {
  id: string
  kind: 'viewing' | 'followup' | 'task' | 'new-lead'
  /** When it is due (ISO), or when a new lead arrived. */
  at: string | null
  title: string
  detail: string
  leadId: string | number | null
  /** The task, for the tick button. */
  task?: TaskItem
}

export type MyDay = {
  overdue: DayEntry[]
  today: DayEntry[]
  newLeads: DayEntry[]
}

const same = (a: unknown, b: unknown) => a != null && b != null && String(a) === String(b)
const byTime = (a: DayEntry, b: DayEntry) => (a.at ?? '').localeCompare(b.at ?? '')

/**
 * The day for `userId`, or for everyone the person can see when `everyone` is
 * set (managers and admins; an agent's data is already only their own).
 */
export function buildMyDay({
  leads,
  tasks,
  viewings,
  userId,
  everyone,
  now = new Date(),
}: {
  leads: Lead[]
  tasks: TaskItem[]
  viewings: ViewingItem[]
  userId: string | number
  everyone: boolean
  now?: Date
}): MyDay {
  const mine = (owner: unknown) => everyone || same(owner, userId)
  const leadById = new Map(leads.map((lead) => [String(lead.id), lead]))
  const overdue: DayEntry[] = []
  const today: DayEntry[] = []
  const scheduled = new Set<string>()

  for (const lead of leads) {
    if (!mine(lead.agentId) || !isOpenLead(lead) || !lead.nextFollowUpISO) continue
    const entry: DayEntry = {
      id: `followup:${lead.id}`,
      kind: 'followup',
      at: lead.nextFollowUpISO,
      title: lead.name,
      detail: `Follow-up · ${lead.stage}`,
      leadId: lead.id,
    }
    if (followUpOverdue(lead, now)) overdue.push(entry)
    else if (isToday(lead.nextFollowUpISO, now)) today.push(entry)
    else continue
    scheduled.add(String(lead.id))
  }

  for (const task of tasks) {
    if (task.done || !task.dueAt || !mine(task.assigneeId)) continue
    const entry: DayEntry = {
      id: `task:${task.id}`,
      kind: 'task',
      at: task.dueAt,
      title: task.title,
      detail: task.leadId != null ? `Task · ${task.lead}` : 'Task',
      leadId: task.leadId ?? null,
      task,
    }
    if (isPast(task.dueAt, now)) overdue.push(entry)
    else if (isToday(task.dueAt, now)) today.push(entry)
  }

  for (const viewing of viewings) {
    if (viewing.status !== 'scheduled' || !mine(viewing.agentId) || !isToday(viewing.scheduledAt, now)) continue
    const lead = leadById.get(String(viewing.leadId))
    today.push({
      id: `viewing:${viewing.id}`,
      kind: 'viewing',
      at: viewing.scheduledAt,
      title: lead?.name ?? viewing.leadName,
      detail: `Viewing · ${viewing.propertyTitle || viewing.location || 'Property to confirm'}`,
      leadId: viewing.leadId,
    })
  }

  // New and never contacted (calls, WhatsApp and viewings all count as contact).
  const newLeads = leads
    .filter(
      (lead) =>
        lead.stage === 'New' &&
        !lead.firstContactISO &&
        !lead.lastContactedISO &&
        mine(lead.agentId) &&
        !scheduled.has(String(lead.id)),
    )
    .sort((a, b) => (b.createdAtISO ?? '').localeCompare(a.createdAtISO ?? ''))
    .map<DayEntry>((lead) => ({
      id: `new:${lead.id}`,
      kind: 'new-lead',
      at: lead.createdAtISO ?? null,
      title: lead.name,
      detail: `New lead · ${lead.source}`,
      leadId: lead.id,
    }))

  return { overdue: overdue.sort(byTime), today: today.sort(byTime), newLeads }
}

/** "3 viewings · 5 follow-ups · 2 tasks" for today's agenda. */
export function daySummary(day: MyDay) {
  const count = (kind: DayEntry['kind']) => day.today.filter((entry) => entry.kind === kind).length
  const part = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : '')
  return [
    part(count('viewing'), 'viewing', 'viewings'),
    part(count('followup'), 'follow-up', 'follow-ups'),
    part(count('task'), 'task', 'tasks'),
  ]
    .filter(Boolean)
    .join(' · ')
}
