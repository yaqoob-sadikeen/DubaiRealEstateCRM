'use server'

// Each person's private calendar link (viewings they run), for Google, Apple or
// Outlook Calendar to subscribe to. Anyone signed in manages their own link.

import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { calendarFeeds } from '@/db/schema'
import { fail, SESSION_EXPIRED, throttle, type ActionResult } from '@/lib/action-helpers'
import { getCurrentAppUser } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import { hashCalendarToken, newCalendarToken } from '@/lib/calendar-links'
import { logError } from '@/lib/log'

export type CalendarLinkStatus = { active: boolean; createdAt: string | null; lastReadAt: string | null }

async function signedIn() {
  const user = await getCurrentAppUser()
  if (!user) return { error: fail(SESSION_EXPIRED) }
  const limited = throttle(user)
  if (limited) return { error: limited }
  return { user }
}

export async function calendarLinkStatusAction(): Promise<ActionResult<CalendarLinkStatus>> {
  const { user, error } = await signedIn()
  if (!user) return error
  try {
    const [feed] = await db.select().from(calendarFeeds).where(eq(calendarFeeds.userId, user.id)).limit(1)
    return {
      ok: true,
      data: { active: Boolean(feed), createdAt: feed?.createdAt.toISOString() ?? null, lastReadAt: feed?.lastReadAt?.toISOString() ?? null },
    }
  } catch (caught) {
    logError('calendarLinkStatusAction', caught, { userId: user.id })
    return fail('Your calendar link could not be loaded.')
  }
}

/** Makes a new link (any earlier one stops working). The secret is returned once. */
export async function createCalendarLinkAction(): Promise<ActionResult<{ token: string }>> {
  const { user, error } = await signedIn()
  if (!user) return error
  try {
    const token = newCalendarToken()
    await db.transaction(async (tx) => {
      await tx.delete(calendarFeeds).where(eq(calendarFeeds.userId, user.id))
      await tx.insert(calendarFeeds).values({ userId: user.id, tokenHash: hashCalendarToken(token) })
    })
    await audit({ actor: user, action: 'calendar.link', entityType: 'user', entityId: user.id, summary: `${user.name} made a new calendar link` })
    return { ok: true, data: { token } }
  } catch (caught) {
    logError('createCalendarLinkAction', caught, { userId: user.id })
    return fail('The calendar link could not be made.')
  }
}

export async function revokeCalendarLinkAction(): Promise<ActionResult> {
  const { user, error } = await signedIn()
  if (!user) return error
  try {
    await db.delete(calendarFeeds).where(eq(calendarFeeds.userId, user.id))
    await audit({ actor: user, action: 'calendar.link_off', entityType: 'user', entityId: user.id, summary: `${user.name} turned off their calendar link` })
    return { ok: true, data: undefined }
  } catch (caught) {
    logError('revokeCalendarLinkAction', caught, { userId: user.id })
    return fail('The calendar link could not be turned off.')
  }
}
