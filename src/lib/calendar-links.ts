import 'server-only'

// Private calendar links: each person may have one. The secret is shown once
// when the link is made; only its SHA-256 hash is stored (calendar_feeds).

import { createHash, randomBytes } from 'crypto'
import { and, eq, gte, isNull, lte } from 'drizzle-orm'
import { db } from '@/db'
import { calendarFeeds, leads, properties, users, viewings } from '@/db/schema'

export const newCalendarToken = () => `cal_${randomBytes(24).toString('base64url')}`
export const hashCalendarToken = (token: string) => createHash('sha256').update(token).digest('hex')
const looksLikeToken = (token: string) => /^cal_[A-Za-z0-9_-]{32}$/.test(token)

/** The active staff member a calendar link belongs to, or undefined. Accepts "<token>.ics". */
export async function calendarOwner(rawToken: string) {
  const token = rawToken.replace(/\.ics$/i, '')
  if (!looksLikeToken(token)) return undefined
  const [row] = await db
    .select({ feed: calendarFeeds, user: users })
    .from(calendarFeeds)
    .innerJoin(users, eq(users.id, calendarFeeds.userId))
    .where(and(eq(calendarFeeds.tokenHash, hashCalendarToken(token)), eq(users.active, true)))
    .limit(1)
  return row
}

/** Viewings this person runs, from 60 days back to a year ahead (archived leads left out). */
export async function calendarViewings(userId: string, now = new Date()) {
  const from = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000)
  const to = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000)
  const rows = await db
    .select({ viewing: viewings, leadName: leads.name, propertyTitle: properties.title, propertyArea: properties.area })
    .from(viewings)
    .innerJoin(leads, and(eq(viewings.leadId, leads.id), isNull(leads.archivedAt)))
    .leftJoin(properties, eq(viewings.propertyId, properties.id))
    .where(and(eq(viewings.agentId, userId), gte(viewings.scheduledAt, from), lte(viewings.scheduledAt, to)))
    .limit(2000)
  return rows.map(({ viewing, leadName, propertyTitle, propertyArea }) => ({
    id: viewing.id,
    leadName,
    propertyTitle: propertyTitle ?? '',
    location: viewing.location || (propertyTitle ? `${propertyTitle}, ${propertyArea}` : ''),
    scheduledAt: viewing.scheduledAt.toISOString(),
    status: viewing.status,
  }))
}
