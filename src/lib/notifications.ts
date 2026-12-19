// Push notifications: what is sent, when, and with what wording. Pure logic
// shared by the server (sending) and the screens (Settings, opening a
// notification), so it can be unit-tested.
//
// Notifications show on the lock screen, so they carry only what an agent
// needs at a glance (client name, time, place) and never notes, budgets or
// documents.

import { dayLabel, dubaiDayKey, dubaiParts, formatClock } from './dubai-time'

export type NotificationKind = 'assignments' | 'reminders' | 'summary' | 'messages'

/** Which notifications a person wants. Every kind is on unless turned off. */
export type NotificationPrefs = Record<NotificationKind, boolean>

export const DEFAULT_PREFS: NotificationPrefs = { assignments: true, reminders: true, summary: true, messages: true }

export const NOTIFICATION_OPTIONS: Array<{ key: NotificationKind; label: string; hint: string }> = [
  {
    key: 'assignments',
    label: 'New leads and viewings for me',
    hint: 'When a lead is assigned to you or someone books a viewing for you. Managers also hear about portal leads that no agent took.',
  },
  {
    key: 'reminders',
    label: 'Reminders',
    hint: '15 minutes before a task or follow-up is due, and 1 hour before a viewing.',
  },
  {
    key: 'summary',
    label: 'Morning summary',
    hint: '08:30 Dubai time: today’s viewings, tasks and follow-ups, and anything overdue.',
  },
  {
    key: 'messages',
    label: 'WhatsApp replies',
    hint: 'When one of your clients replies to a WhatsApp message sent from the CRM (the message itself is not shown on the lock screen).',
  },
]

export function resolvePrefs(stored?: Partial<NotificationPrefs> | null): NotificationPrefs {
  const prefs = { ...DEFAULT_PREFS }
  for (const key of Object.keys(DEFAULT_PREFS) as NotificationKind[]) {
    if (typeof stored?.[key] === 'boolean') prefs[key] = stored[key]
  }
  return prefs
}

// --- Timing ------------------------------------------------------------------

/** How long before the moment each reminder is sent. */
export const REMINDER_MINUTES = { task: 15, followUp: 15, viewing: 60 } as const
/**
 * After a restart, reminders for things that became due in the last few minutes
 * are still sent; older ones are skipped rather than arriving late in a burst.
 */
export const LATE_GRACE_MINUTES = 10

const MINUTE = 60_000

/** Whether a reminder for something at `at` should go out now. */
export function reminderDue(at: Date, minutesBefore: number, now: Date = new Date()) {
  const time = at.getTime()
  return time > now.getTime() - LATE_GRACE_MINUTES * MINUTE && time <= now.getTime() + minutesBefore * MINUTE
}

/** The window [from, to] of due times worth reminding about now. */
export function reminderWindow(minutesBefore: number, now: Date = new Date()) {
  return {
    from: new Date(now.getTime() - LATE_GRACE_MINUTES * MINUTE),
    to: new Date(now.getTime() + minutesBefore * MINUTE),
  }
}

/** The morning summary goes out from 08:30 Dubai time (or late, until 11:00, if the server was down). */
export const SUMMARY_FROM = '08:30'
export const SUMMARY_UNTIL = '11:00'

export function summaryWindowOpen(now: Date = new Date()) {
  const { time } = dubaiParts(now)
  return time >= SUMMARY_FROM && time < SUMMARY_UNTIL
}

/** Each reminder is sent once; the key changes when the time changes, so a rescheduled item is reminded again. */
export const reminderKey = (kind: 'task' | 'followup' | 'viewing', id: string, at: Date) =>
  `${kind}:${id}:${at.toISOString()}`
export const summaryKey = (now: Date = new Date()) => `summary:${dubaiDayKey(now)}`

// --- Messages ----------------------------------------------------------------

export type PushPayload = {
  title: string
  body: string
  /** Where tapping it leads, inside the app. */
  url: string
  /** Notifications with the same tag replace each other instead of piling up. */
  tag?: string
}

export const leadUrl = (leadId: string | number) => `/?lead=${encodeURIComponent(String(leadId))}`
export const TASKS_URL = '/?page=tasks'
export const HOME_URL = '/'

/** "Today, 2:30 PM", "Tomorrow, 9:00 AM" or "Sun, 14 Dec, 10:00 AM", in Dubai time. */
export function whenLabel(at: Date, now: Date = new Date()) {
  const { date, time } = dubaiParts(at)
  return `${dayLabel(date, now)}, ${formatClock(time)}`
}

const clock = (at: Date) => formatClock(dubaiParts(at).time)

export const messages = {
  taskReminder: (task: { id: string; title: string; dueAt: Date; leadId?: string | null; leadName?: string | null }): PushPayload => ({
    title: `Task due at ${clock(task.dueAt)}`,
    body: task.leadName ? `${task.title} · ${task.leadName}` : task.title,
    url: task.leadId ? leadUrl(task.leadId) : TASKS_URL,
    tag: `task-${task.id}`,
  }),
  followUpReminder: (lead: { id: string; name: string; at: Date }): PushPayload => ({
    title: `Follow-up at ${clock(lead.at)}`,
    body: `Follow up with ${lead.name}`,
    url: leadUrl(lead.id),
    tag: `followup-${lead.id}`,
  }),
  viewingReminder: (viewing: { id: string; leadId: string; leadName: string; place: string; at: Date }): PushPayload => ({
    title: `Viewing at ${clock(viewing.at)}`,
    body: `${viewing.leadName} · ${viewing.place}`,
    url: leadUrl(viewing.leadId),
    tag: `viewing-${viewing.id}`,
  }),
  leadAssigned: (lead: { id: string; name: string; source: string }, by?: string | null): PushPayload => ({
    title: 'New lead assigned to you',
    body: `${lead.name} · ${lead.source}${by ? ` · from ${by}` : ''}`,
    url: leadUrl(lead.id),
    tag: `lead-${lead.id}`,
  }),
  leadsAssigned: (count: number, by: string): PushPayload => ({
    title: count === 1 ? 'New lead assigned to you' : `${count} new leads assigned to you`,
    body: `Imported from a spreadsheet by ${by}`,
    url: '/?page=leads',
    tag: 'lead-import',
  }),
  viewingBooked: (
    viewing: { leadId: string; leadName: string; place: string; at: Date },
    by: string,
    moved = false,
    now: Date = new Date(),
  ): PushPayload => ({
    title: moved ? 'Viewing moved' : 'Viewing booked for you',
    body: `${viewing.leadName} · ${viewing.place} · ${whenLabel(viewing.at, now)} (by ${by})`,
    url: leadUrl(viewing.leadId),
  }),
  /** Never includes the message text: it would show on the lock screen. */
  whatsappReply: (lead: { id: string; name: string }): PushPayload => ({
    title: 'WhatsApp reply',
    body: `${lead.name} replied on WhatsApp`,
    url: leadUrl(lead.id),
    tag: `whatsapp-${lead.id}`,
  }),
  test: (): PushPayload => ({
    title: 'Notifications are working',
    body: 'You’ll get reminders and new leads on this device.',
    url: HOME_URL,
    tag: 'test',
  }),
}

// --- Morning summary ---------------------------------------------------------

export type SummaryCounts = {
  viewingsToday: number
  tasksToday: number
  followUpsToday: number
  tasksOverdue: number
  followUpsOverdue: number
  paymentsOverdue: number
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`

/** The morning summary, or null when there is nothing to report. */
export function summaryMessage(name: string, counts: SummaryCounts): PushPayload | null {
  const today = [
    counts.viewingsToday && plural(counts.viewingsToday, 'viewing'),
    counts.tasksToday && plural(counts.tasksToday, 'task'),
    counts.followUpsToday && plural(counts.followUpsToday, 'follow-up'),
  ].filter(Boolean)
  const overdue = [
    counts.tasksOverdue && plural(counts.tasksOverdue, 'task'),
    counts.followUpsOverdue && plural(counts.followUpsOverdue, 'follow-up'),
    counts.paymentsOverdue && plural(counts.paymentsOverdue, 'client payment'),
  ].filter(Boolean)
  const parts = [
    today.length ? `Today: ${today.join(', ')}.` : '',
    overdue.length ? `Overdue: ${overdue.join(', ')}.` : '',
  ].filter(Boolean)
  if (!parts.length) return null
  const first = name.trim().split(/\s+/)[0] || 'there'
  return { title: `Good morning, ${first}`, body: parts.join(' '), url: HOME_URL, tag: 'summary' }
}

// --- Devices and opening -----------------------------------------------------

/** Push services browsers use (Chrome/Edge/Samsung/Opera: Google; Safari: Apple; Firefox: Mozilla; Windows apps: Microsoft). */
const PUSH_SERVICE_HOSTS = ['fcm.googleapis.com', 'android.googleapis.com', 'push.apple.com', 'push.services.mozilla.com', 'notify.windows.com']

/** Only real push services: the server sends to this address, so nothing else is accepted. */
export function isPushServiceUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2000) return false
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase()
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.port &&
      PUSH_SERVICE_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))
    )
  } catch {
    return false
  }
}

/** "Chrome on Android", "Safari on iPhone"... for the device list in Settings. */
export function deviceLabel(userAgent: string) {
  const ua = userAgent || ''
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Mac OS X|Macintosh/.test(ua)
            ? 'Mac'
            : /Linux/.test(ua)
              ? 'Linux'
              : ''
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /SamsungBrowser/.test(ua)
      ? 'Samsung Internet'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\/|CriOS/.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'Browser'
  return os ? `${browser} on ${os}` : browser
}

export type OpenTarget = { leadId?: string; page?: 'tasks' | 'leads' }

/** Reads where a tapped notification should lead ("/?lead=…" or "/?page=tasks"). */
export function parseOpenTarget(url: string): OpenTarget | null {
  let params: URLSearchParams
  try {
    params = new URL(url, 'https://crm.invalid').searchParams
  } catch {
    return null
  }
  const lead = params.get('lead')
  if (lead && /^[\w-]{1,64}$/.test(lead)) return { leadId: lead }
  const page = params.get('page')
  if (page === 'tasks' || page === 'leads') return { page }
  return null
}
