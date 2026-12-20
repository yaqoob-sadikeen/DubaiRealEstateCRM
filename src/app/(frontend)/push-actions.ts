'use server'

// Push notification settings: devices that receive notifications and which
// kinds each person wants. Everyone manages only their own.

import { createHash } from 'crypto'
import { and, desc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { pushSubscriptions, users } from '@/db/schema'
import { fail, SESSION_EXPIRED, throttle, type ActionResult } from '@/lib/action-helpers'
import { getCurrentAppUser, getSessionState } from '@/lib/app-auth'
import { isUuid } from '@/lib/lead-validation'
import { logError } from '@/lib/log'
import {
  DEFAULT_PREFS,
  deviceLabel,
  resolveQuietHours,
  type QuietHours,
  isPushServiceUrl,
  messages,
  resolvePrefs,
  type NotificationKind,
  type NotificationPrefs,
} from '@/lib/notifications'
import { pushConfigured, sendPush } from '@/lib/push'

export type PushDevice = { id: string; device: string; addedISO: string; lastSentISO: string | null }
export type NotificationSettings = {
  /** False until the server has VAPID keys. */
  available: boolean
  prefs: NotificationPrefs
  devices: PushDevice[]
  /** No notifications in these hours (new leads and security alerts still come through). */
  quietHours: QuietHours
}

const hashEndpoint = (endpoint: string) => createHash('sha256').update(endpoint).digest('hex')
const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/

const validEndpoint = (value: unknown) => (isPushServiceUrl(value) ? value : null)

async function devicesOf(userId: string): Promise<PushDevice[]> {
  const rows = await db
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId))
    .orderBy(desc(pushSubscriptions.createdAt))
  return rows.map((row) => ({
    id: row.id,
    device: row.device || 'Browser',
    addedISO: row.createdAt.toISOString(),
    lastSentISO: row.lastSentAt?.toISOString() ?? null,
  }))
}

export async function loadNotificationSettingsAction(): Promise<ActionResult<NotificationSettings>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  try {
    return {
      ok: true,
      data: {
        available: pushConfigured(),
        prefs: resolvePrefs(user.notificationPrefs),
        devices: await devicesOf(user.id),
        quietHours: resolveQuietHours(user.quietHours),
      },
    }
  } catch (error) {
    logError('loadNotificationSettingsAction', error, { userId: user.id })
    return fail('Notification settings could not be loaded.')
  }
}

/** Saves this browser's push subscription for the signed-in person (moves it over if someone else used it). */
export async function savePushSubscriptionAction(input: {
  endpoint: string
  keys: { p256dh: string; auth: string }
  userAgent?: string
}): Promise<ActionResult<PushDevice[]>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!pushConfigured()) return fail('Notifications are not set up on the server yet.')
  const endpoint = validEndpoint(input?.endpoint)
  const p256dh = input?.keys?.p256dh
  const auth = input?.keys?.auth
  if (
    !endpoint ||
    typeof p256dh !== 'string' ||
    typeof auth !== 'string' ||
    p256dh.length > 255 ||
    auth.length > 255 ||
    !BASE64URL.test(p256dh) ||
    !BASE64URL.test(auth)
  ) {
    return fail('This browser gave an invalid notification address. Please try again.')
  }
  const device = deviceLabel(typeof input.userAgent === 'string' ? input.userAgent.slice(0, 400) : '')
  // Tied to this sign-in, so signing this device out from elsewhere also stops its notifications.
  const sessionId = (await getSessionState())?.sessionId ?? null
  try {
    await db
      .insert(pushSubscriptions)
      .values({ userId: user.id, endpoint, endpointHash: hashEndpoint(endpoint), p256dh, auth, device, sessionId })
      .onDuplicateKeyUpdate({ set: { userId: user.id, p256dh, auth, device, sessionId } })
    return { ok: true, data: await devicesOf(user.id) }
  } catch (error) {
    logError('savePushSubscriptionAction', error, { userId: user.id })
    return fail('Notifications could not be turned on.')
  }
}

/** Forgets this browser (turning notifications off here, or signing out). */
export async function deletePushSubscriptionAction(endpointValue: string): Promise<ActionResult<PushDevice[]>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const endpoint = validEndpoint(endpointValue)
  if (!endpoint) return { ok: true, data: await devicesOf(user.id) }
  try {
    await db
      .delete(pushSubscriptions)
      .where(and(eq(pushSubscriptions.endpointHash, hashEndpoint(endpoint)), eq(pushSubscriptions.userId, user.id)))
    return { ok: true, data: await devicesOf(user.id) }
  } catch (error) {
    logError('deletePushSubscriptionAction', error, { userId: user.id })
    return fail('Notifications could not be turned off.')
  }
}

/** Removes one of your devices from the list (e.g. an old phone). */
export async function removePushDeviceAction(deviceId: string): Promise<ActionResult<PushDevice[]>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isUuid(deviceId)) return fail('This device could not be found.')
  try {
    await db
      .delete(pushSubscriptions)
      .where(and(eq(pushSubscriptions.id, deviceId), eq(pushSubscriptions.userId, user.id)))
    return { ok: true, data: await devicesOf(user.id) }
  } catch (error) {
    logError('removePushDeviceAction', error, { userId: user.id })
    return fail('The device could not be removed.')
  }
}

export async function saveNotificationPrefsAction(
  input: Partial<Record<NotificationKind, unknown>>,
): Promise<ActionResult<NotificationPrefs>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  const prefs = { ...resolvePrefs(user.notificationPrefs) }
  for (const key of Object.keys(DEFAULT_PREFS) as NotificationKind[]) {
    if (typeof input?.[key] === 'boolean') prefs[key] = input[key] as boolean
  }
  try {
    await db.update(users).set({ notificationPrefs: prefs }).where(eq(users.id, user.id))
    return { ok: true, data: prefs }
  } catch (error) {
    logError('saveNotificationPrefsAction', error, { userId: user.id })
    return fail('Your notification choices could not be saved.')
  }
}

/** Quiet hours: no notifications at night or on days off (your own setting, all your devices). */
export async function saveQuietHoursAction(input: unknown): Promise<ActionResult<QuietHours>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  const quiet = resolveQuietHours(input)
  if (quiet.on && quiet.from === quiet.to && quiet.daysOff.length === 0) {
    return fail('Choose different start and end times, or a day off.')
  }
  if (quiet.daysOff.length === 7) return fail('Leave at least one day with notifications, or turn notifications off instead.')
  try {
    await db.update(users).set({ quietHours: quiet }).where(eq(users.id, user.id))
    return { ok: true, data: quiet }
  } catch (error) {
    logError('saveQuietHoursAction', error, { userId: user.id })
    return fail('Your quiet hours could not be saved.')
  }
}

/** Sends a test notification to all of your devices. */
export async function sendTestPushAction(): Promise<ActionResult<number>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!pushConfigured()) return fail('Notifications are not set up on the server yet.')
  const reached = await sendPush([user.id], messages.test(), { kind: 'test' })
  if (reached === 0) return fail('No device received it. Turn notifications on for this device first.')
  return { ok: true, data: reached }
}
