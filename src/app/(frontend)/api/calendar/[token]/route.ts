// A person's viewings as a calendar (iCalendar), for the private link made in
// Settings → Calendar. Calendar apps read it about once an hour. Events carry
// names, times and places only (src/lib/calendar.ts), never notes or budgets.

import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { calendarFeeds } from '@/db/schema'
import { icsCalendar, viewingCalendarEvent } from '@/lib/calendar'
import { calendarOwner, calendarViewings } from '@/lib/calendar-links'
import { logError, logWarn } from '@/lib/log'
import { rateLimit } from '@/lib/rate-limit'

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const owner = await calendarOwner(token)
  if (!owner) {
    logWarn('calendarFeed', 'Unknown or turned-off calendar link', { tokenPrefix: token.slice(0, 6) })
    return new Response('Not found.', { status: 404 })
  }
  const limit = rateLimit(`calendar:${owner.feed.id}`, 30, 60_000)
  if (!limit.ok) return new Response('Too many requests.', { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } })
  try {
    const now = new Date()
    const events = (await calendarViewings(owner.user.id, now)).map(viewingCalendarEvent)
    // Note when it was last read (at most every few minutes, to spare the database).
    if (!owner.feed.lastReadAt || now.getTime() - owner.feed.lastReadAt.getTime() > 5 * 60_000) {
      await db.update(calendarFeeds).set({ lastReadAt: now }).where(eq(calendarFeeds.id, owner.feed.id))
    }
    return new Response(icsCalendar(events, 'Svish Realty viewings', now), {
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': 'inline; filename="svish-viewings.ics"',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex',
      },
    })
  } catch (error) {
    logError('calendarFeed', error, { userId: owner.user.id })
    return new Response('The calendar could not be built. Please retry.', { status: 500 })
  }
}
