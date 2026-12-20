// The desktop Calendar page: one week (Monday to Sunday, Dubai time) of viewings,
// tasks and follow-ups. Pure and client-safe; the items come from calendarItems()
// in crm-insights, the same list the phone's calendar uses.

import type { CalendarItem } from '@/lib/crm-insights'
import { addDaysToKey, dubaiDayKey, dubaiDayStart, dubaiParts, weekRangeLabel, weekStartKey } from '@/lib/dubai-time'

export type CalendarKind = CalendarItem['kind']
export const CALENDAR_KINDS: CalendarKind[] = ['viewing', 'task', 'followup']
export const CALENDAR_KIND_LABELS: Record<CalendarKind, string> = {
  viewing: 'Viewings',
  task: 'Tasks',
  followup: 'Follow-ups',
}

export type WeekDay = {
  key: string
  /** "Mon" */
  weekday: string
  /** "14 Dec" */
  date: string
  isToday: boolean
  items: Array<CalendarItem & { time: string }>
}

const same = (a: unknown, b: unknown) => a != null && b != null && String(a) === String(b)

/** Monday of the week holding `dayKey` (defaults to this week). */
export const weekOf = (dayKey: string = dubaiDayKey()) => weekStartKey(dayKey)

/** "14 – 20 Dec" for the week starting on `startKey`. */
export const weekTitle = (startKey: string) => weekRangeLabel(dubaiDayStart(startKey))

/** Seven days from `startKey`, each with its items in time order. */
export function buildWeek({
  items,
  startKey,
  userId,
  mine,
  kinds = CALENDAR_KINDS,
  showDone = true,
  now = new Date(),
}: {
  items: CalendarItem[]
  startKey: string
  userId: string | number
  /** Only this person's items (managers and the admin can show everyone's). */
  mine: boolean
  kinds?: CalendarKind[]
  /** Completed tasks and viewings that already happened (shown greyed). */
  showDone?: boolean
  now?: Date
}): WeekDay[] {
  const today = dubaiDayKey(now)
  const keys = Array.from({ length: 7 }, (_, index) => addDaysToKey(startKey, index))
  const wanted = new Set(kinds)
  const byDay = new Map<string, WeekDay['items']>(keys.map((key) => [key, []]))
  for (const item of items) {
    const day = byDay.get(item.dayKey)
    if (!day || !wanted.has(item.kind)) continue
    if (mine && !same(item.ownerId, userId)) continue
    if (!showDone && item.done) continue
    day.push({ ...item, time: dubaiParts(new Date(item.at)).time })
  }
  return keys.map((key) => {
    const [y, m, d] = key.split('-').map(Number)
    const date = new Date(Date.UTC(y, m - 1, d))
    return {
      key,
      weekday: new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short' }).format(date),
      date: new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(date),
      isToday: key === today,
      items: (byDay.get(key) ?? []).sort((a, b) => a.at.localeCompare(b.at) || a.title.localeCompare(b.title)),
    }
  })
}

/** "3 viewings · 5 tasks · 2 follow-ups" for the week, or "" when it is empty. */
export function weekSummary(days: WeekDay[]) {
  const count = (kind: CalendarKind) => days.reduce((sum, day) => sum + day.items.filter((item) => item.kind === kind).length, 0)
  const parts: string[] = []
  const viewings = count('viewing')
  const tasks = count('task')
  const followUps = count('followup')
  if (viewings) parts.push(`${viewings} viewing${viewings === 1 ? '' : 's'}`)
  if (tasks) parts.push(`${tasks} task${tasks === 1 ? '' : 's'}`)
  if (followUps) parts.push(`${followUps} follow-up${followUps === 1 ? '' : 's'}`)
  return parts.join(' · ')
}
