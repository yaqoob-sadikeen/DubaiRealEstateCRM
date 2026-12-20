// "Move all overdue to tomorrow": the same time of day, tomorrow (Dubai). Pure,
// shared by the server action, the screens and the demo logins.

import { addDaysToKey, dubaiDayKey, dubaiParts, isoFromDubai } from './dubai-time'

/** The same Dubai clock time on the day after `now`. */
export function tomorrowSameTime(dueISO: string, now: Date = new Date()) {
  const { time } = dubaiParts(new Date(dueISO))
  return isoFromDubai(addDaysToKey(dubaiDayKey(now), 1), time)
}

export type OverdueItems = { taskIds: string[]; leadIds: string[] }

/** The person's own overdue open tasks and follow-ups on open leads. */
export function ownOverdue(
  tasks: Array<{ id: string | number; done: boolean; dueAt?: string | null; assigneeId?: string | number | null }>,
  leads: Array<{ id: string | number; stage: string; nextFollowUpISO?: string | null; agentId?: string | number | null }>,
  userId: string | number,
  now: Date = new Date(),
): OverdueItems {
  const mine = (owner: unknown) => owner != null && String(owner) === String(userId)
  const late = (iso?: string | null) => Boolean(iso) && new Date(iso!).getTime() < now.getTime()
  return {
    taskIds: tasks.filter((task) => !task.done && mine(task.assigneeId) && late(task.dueAt)).map((task) => String(task.id)),
    leadIds: leads
      .filter((lead) => !['Won', 'Lost'].includes(lead.stage) && mine(lead.agentId) && late(lead.nextFollowUpISO))
      .map((lead) => String(lead.id)),
  }
}

/** "3 tasks and 2 follow-ups moved to tomorrow". */
export function movedMessage(tasks: number, followUps: number) {
  const part = (n: number, one: string) => (n ? `${n} ${one}${n === 1 ? '' : 's'}` : '')
  const items = [part(tasks, 'task'), part(followUps, 'follow-up')].filter(Boolean).join(' and ')
  return items ? `${items} moved to tomorrow` : 'Nothing overdue to move'
}
