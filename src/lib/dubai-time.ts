// Every date in the CRM is shown and grouped in Dubai time, whatever the
// device or server clock says. The UAE has no daylight saving, so Dubai is
// always UTC+4.
//
// "Day keys" are calendar days written as YYYY-MM-DD.

export const DUBAI_TZ = 'Asia/Dubai'
const DUBAI_OFFSET = '+04:00'
const DAY_MS = 24 * 60 * 60 * 1000

const pad = (n: number) => String(n).padStart(2, '0')

const partsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: DUBAI_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** A moment as Dubai calendar day ("2026-12-08") and time ("14:30"). */
export function dubaiParts(date: Date) {
  const parts = Object.fromEntries(
    partsFormatter.formatToParts(date).map((part) => [part.type, part.value]),
  )
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  }
}

const parseIso = (iso?: string | Date | null) => {
  if (!iso) return null
  const date = iso instanceof Date ? iso : new Date(iso)
  return Number.isNaN(date.getTime()) ? null : date
}

/** Today's (or the given moment's) day key in Dubai. */
export const dubaiDayKey = (date: Date = new Date()) => dubaiParts(date).date

/** Shifts a day key by whole days. */
export function addDaysToKey(key: string, days: number) {
  const [y, m, d] = key.split('-').map(Number)
  const shifted = new Date(Date.UTC(y, m - 1, d + days))
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`
}

/** Monday of the week containing the day key. */
export function weekStartKey(key: string) {
  const [y, m, d] = key.split('-').map(Number)
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0 = Sunday
  return addDaysToKey(key, -((weekday + 6) % 7))
}

/** The moment a Dubai day and time ("HH:mm", default midday) happen, as ISO. */
export function isoFromDubai(dayKey: string, time = '12:00') {
  return new Date(`${dayKey}T${time}:00${DUBAI_OFFSET}`).toISOString()
}

/** Start (00:00 Dubai) of a day key, as a Date. */
export const dubaiDayStart = (dayKey: string) => new Date(`${dayKey}T00:00:00${DUBAI_OFFSET}`)

/** "14:30" → "2:30 PM" */
export function formatClock(time: string) {
  const [h, m] = time.split(':').map(Number)
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`
}

const shortDay = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
})
const shortDayWithYear = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

/** "Today", "Tomorrow", "Yesterday", "Mon, 8 Dec" (adds the year when it differs). */
export function dayLabel(dayKey: string, now: Date = new Date()) {
  const today = dubaiDayKey(now)
  if (dayKey === today) return 'Today'
  if (dayKey === addDaysToKey(today, 1)) return 'Tomorrow'
  if (dayKey === addDaysToKey(today, -1)) return 'Yesterday'
  const [y, m, d] = dayKey.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return dayKey.slice(0, 4) === today.slice(0, 4)
    ? shortDay.format(date)
    : shortDayWithYear.format(date)
}

/** "Today, 2:30 PM" / "Mon, 8 Dec, 9:00 AM", or the fallback when there is no date. */
export function formatDateTime(iso?: string | Date | null, fallback = 'Not scheduled') {
  const date = parseIso(iso)
  if (!date) return fallback
  const { date: key, time } = dubaiParts(date)
  return `${dayLabel(key)}, ${formatClock(time)}`
}

/** "Just now", "25 min ago", "3 h ago", "Yesterday", "4 days ago", "8 Dec". */
export function formatRelative(iso?: string | Date | null, fallback = 'No activity yet') {
  const date = parseIso(iso)
  if (!date) return fallback
  const diff = Date.now() - date.getTime()
  if (diff < 60_000) return 'Just now'
  if (diff < 60 * 60_000) return `${Math.floor(diff / 60_000)} min ago`
  const key = dubaiDayKey(date)
  const today = dubaiDayKey()
  if (key === today) return `${Math.floor(diff / (60 * 60_000))} h ago`
  if (key === addDaysToKey(today, -1)) return 'Yesterday'
  const days = Math.round((dubaiDayStart(today).getTime() - dubaiDayStart(key).getTime()) / DAY_MS)
  if (days < 7) return `${days} days ago`
  return dayLabel(key)
}

/** True when the moment has passed. */
export const isPast = (iso?: string | null, now: Date = new Date()) => {
  const date = parseIso(iso)
  return Boolean(date && date.getTime() < now.getTime())
}

/** True when the moment falls on today's Dubai date. */
export const isToday = (iso?: string | null, now: Date = new Date()) => {
  const date = parseIso(iso)
  return Boolean(date && dubaiDayKey(date) === dubaiDayKey(now))
}

/** "8 – 14 Dec" for the Monday–Sunday week containing `now`. */
export function weekRangeLabel(now: Date = new Date()) {
  const start = weekStartKey(dubaiDayKey(now))
  const end = addDaysToKey(start, 6)
  const fmt = (key: string, withMonth: boolean) => {
    const [y, m, d] = key.split('-').map(Number)
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'UTC',
      day: 'numeric',
      ...(withMonth ? { month: 'short' } : {}),
    }).format(new Date(Date.UTC(y, m - 1, d)))
  }
  const sameMonth = start.slice(0, 7) === end.slice(0, 7)
  return `${fmt(start, !sameMonth)} – ${fmt(end, true)}`
}

/** Dubai hour of day (0–23), for greetings. */
export const dubaiHour = (now: Date = new Date()) => Number(dubaiParts(now).time.slice(0, 2))

/**
 * Default due time for a new task: 5 PM today, or a couple of hours from now
 * once the afternoon has gone, or 9 AM tomorrow late at night. Never in the past.
 */
export function defaultTaskDue(now: Date = new Date()): { date: string; time: string } {
  const today = dubaiDayKey(now)
  const hour = dubaiHour(now)
  if (hour < 15) return { date: today, time: '17:00' }
  if (hour < 22) return { date: today, time: `${String(hour + 2).padStart(2, '0')}:00` }
  return { date: addDaysToKey(today, 1), time: '09:00' }
}

/** "Tuesday, 8 December" for today (or the given moment) in Dubai. */
export const longDayLabel = (now: Date = new Date()) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: DUBAI_TZ,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(now)
