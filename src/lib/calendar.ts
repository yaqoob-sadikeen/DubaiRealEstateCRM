// "Add to calendar" for viewings: a Google Calendar link and an .ics file
// (Outlook, Apple Calendar), and the calendar behind each person's private
// calendar link (/api/calendar/<token>), which calendar apps subscribe to so
// viewings stay up to date. No calendar account is connected to the CRM.

export type CalendarEvent = {
  /** Stable id, so re-importing the same viewing updates it instead of duplicating. */
  uid: string
  title: string
  start: Date
  durationMinutes?: number
  location?: string
  details?: string
  /** Shown struck through or removed by calendar apps. */
  cancelled?: boolean
}

/** 20261210T143000Z */
const utcStamp = (date: Date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')

const endOf = (event: CalendarEvent) => new Date(event.start.getTime() + (event.durationMinutes ?? 60) * 60_000)

export function googleCalendarUrl(event: CalendarEvent) {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates: `${utcStamp(event.start)}/${utcStamp(endOf(event))}`,
    ctz: 'Asia/Dubai',
  })
  if (event.location) params.set('location', event.location)
  if (event.details) params.set('details', event.details)
  return `https://calendar.google.com/calendar/render?${params.toString()}`
}

/** Escapes text for an iCalendar property value (RFC 5545 §3.3.11). */
const icsText = (value: string) =>
  value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1')

const encoder = new TextEncoder()

/** Folds lines longer than 75 octets (UTF-8 bytes, never splitting a character), as calendar apps expect. */
export const fold = (line: string) => {
  const parts: string[] = []
  let current = ''
  let bytes = 0
  for (const char of line) {
    const size = encoder.encode(char).length
    // The first line may hold 75 octets; continuation lines start with a space.
    if (bytes + size > 75) {
      parts.push(current)
      current = ' '
      bytes = 1
    }
    current += char
    bytes += size
  }
  parts.push(current)
  return parts.join('\r\n')
}

const eventLines = (event: CalendarEvent, now: Date, alarm: boolean) => [
  'BEGIN:VEVENT',
  `UID:${event.uid}@svish-crm`,
  `DTSTAMP:${utcStamp(now)}`,
  `DTSTART:${utcStamp(event.start)}`,
  `DTEND:${utcStamp(endOf(event))}`,
  `SUMMARY:${icsText(event.title)}`,
  ...(event.location ? [`LOCATION:${icsText(event.location)}`] : []),
  ...(event.details ? [`DESCRIPTION:${icsText(event.details)}`] : []),
  `STATUS:${event.cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
  ...(alarm && !event.cancelled
    ? ['BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(event.title)}`, 'END:VALARM']
    : []),
  'END:VEVENT',
]

export function icsFile(event: CalendarEvent, now: Date = new Date()) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Svish Realty//CRM//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...eventLines(event, now, true),
    'END:VCALENDAR',
  ]
  return lines.map(fold).join('\r\n') + '\r\n'
}

/** A whole calendar for a subscription link; calendar apps re-read it about hourly. */
export function icsCalendar(events: CalendarEvent[], name: string, now: Date = new Date()) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Svish Realty//CRM//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsText(name)}`,
    'X-WR-TIMEZONE:Asia/Dubai',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
    ...events.flatMap((event) => eventLines(event, now, true)),
    'END:VCALENDAR',
  ]
  return lines.map(fold).join('\r\n') + '\r\n'
}

/** What a viewing looks like in a calendar: names, times and places only, never notes or budgets. */
export function viewingCalendarEvent(viewing: {
  id: string
  leadName: string
  propertyTitle: string
  location: string
  scheduledAt: string
  status: string
}): CalendarEvent {
  const place = viewing.propertyTitle || viewing.location || 'Property'
  const prefix = viewing.status === 'no-show' ? 'No-show: ' : viewing.status === 'cancelled' ? 'Cancelled: ' : ''
  return {
    uid: `viewing-${viewing.id}`,
    title: `${prefix}Viewing: ${place} (${viewing.leadName})`,
    start: new Date(viewing.scheduledAt),
    durationMinutes: 60,
    location: viewing.location || undefined,
    details: 'Property viewing from Svish Realty CRM.',
    cancelled: viewing.status === 'cancelled',
  }
}

/** Downloads an .ics file in the browser. */
export function downloadIcs(event: CalendarEvent, fileName = 'viewing.ics') {
  const url = URL.createObjectURL(new Blob([icsFile(event)], { type: 'text/calendar;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
