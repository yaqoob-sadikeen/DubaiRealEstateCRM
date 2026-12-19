// "My day" on the phone's home screen: what is overdue, today's agenda in time
// order, new leads nobody has contacted yet, and open leads going cold.
// Pure (client-safe, unit-tested).

import type { Lead, TaskItem } from '@/data/mockData'
import type { ViewingItem } from '@/lib/crm-types'
import { followUpOverdue, isOpenLead } from '@/lib/crm-insights'
import { isPast, isToday } from '@/lib/dubai-time'
import { coldReason } from '@/lib/stage-rules'
import type { LeadScore } from '@/lib/lead-score'

export type DayEntry = {
  id: string
  kind: 'viewing' | 'followup' | 'task' | 'new-lead' | 'cold-lead'
  /** When it is due (ISO), when a new lead arrived, or when a cold lead was last contacted. */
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
  /** Open leads nobody has reached for a while: "Still interested?" */
  cold: DayEntry[]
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
  coldReminders = false,
  scores,
  now = new Date(),
}: {
  leads: Lead[]
  tasks: TaskItem[]
  viewings: ViewingItem[]
  userId: string | number
  everyone: boolean
  /** List leads going cold (the admin can turn this off in Settings). */
  coldReminders?: boolean
  /** Hot lead scores: new and going-cold leads are listed hottest first. */
  scores?: Map<string, LeadScore>
  now?: Date
}): MyDay {
  const hottest = (a: DayEntry, b: DayEntry) =>
    (scores?.get(String(b.leadId))?.score ?? -1) - (scores?.get(String(a.leadId))?.score ?? -1)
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

  // Going cold: a viewing still to come counts as a plan, like a follow-up.
  const upcomingViewing = new Set(
    viewings
      .filter((viewing) => viewing.status === 'scheduled' && new Date(viewing.scheduledAt).getTime() > now.getTime())
      .map((viewing) => String(viewing.leadId)),
  )
  const cold = !coldReminders
    ? []
    : leads
        .filter((lead) => mine(lead.agentId) && !scheduled.has(String(lead.id)) && !upcomingViewing.has(String(lead.id)))
        .map((lead) => ({ lead, reason: coldReason(lead, now) }))
        .filter((item): item is { lead: Lead; reason: string } => item.reason !== null)
        // Longest without contact first.
        .sort((a, b) =>
          (a.lead.lastContactedISO ?? a.lead.createdAtISO ?? '').localeCompare(b.lead.lastContactedISO ?? b.lead.createdAtISO ?? ''),
        )
        .map<DayEntry>(({ lead, reason }) => ({
          id: `cold:${lead.id}`,
          kind: 'cold-lead',
          at: lead.lastContactedISO ?? lead.createdAtISO ?? null,
          title: lead.name,
          detail: `${reason} · ${lead.stage}`,
          leadId: lead.id,
        }))

  if (scores) {
    newLeads.sort(hottest)
    cold.sort(hottest)
  }
  return { overdue: overdue.sort(byTime), today: today.sort(byTime), newLeads, cold }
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
