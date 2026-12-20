import 'server-only'

// Sends Web Push notifications to staff devices (Android, desktop browsers, and
// iPhones with the app on the Home Screen). Messages are encrypted for each
// device, so the push service (Google, Apple, Mozilla) cannot read them.
//
// Needs NEXT_PUBLIC_VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY (`npm run push:keys`
// creates them). Without them push is simply off.

import { and, eq, inArray } from 'drizzle-orm'
import { after } from 'next/server'
import { sendNotification, setVapidDetails } from 'web-push'
import { db } from '@/db'
import { pushDeliveries, pushSubscriptions, users } from '@/db/schema'
import { logError, logWarn } from '@/lib/log'
import { inQuietHours, resolvePrefs, type NotificationKind, type PushPayload } from '@/lib/notifications'
import { recordServiceError, recordServiceOk } from '@/lib/service-status'

export type PushTarget = { endpoint: string; keys: { p256dh: string; auth: string } }
type SendOptions = { TTL: number; urgency: 'normal' | 'high'; topic?: string }
type Sender = (target: PushTarget, body: string, options: SendOptions) => Promise<unknown>

let testSender: Sender | null = null
let vapidReady = false

/** Tests replace the network call with their own function (null restores it). */
export function setPushSenderForTests(sender: Sender | null) {
  testSender = sender
}

export const pushConfigured = () =>
  Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY)

function sender(): Sender | null {
  if (testSender) return testSender
  if (!pushConfigured()) return null
  if (!vapidReady) {
    setVapidDetails(
      // Push services contact this address if something is wrong with our messages.
      process.env.VAPID_SUBJECT || 'mailto:admin@example.com',
      process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
      process.env.VAPID_PRIVATE_KEY!,
    )
    vapidReady = true
  }
  return (target, body, options) => sendNotification(target, body, options)
}

// How long a push service keeps trying to reach a phone that is switched off.
const TTL_SECONDS: Record<PushKind, number> = {
  reminders: 60 * 60,
  assignments: 24 * 60 * 60,
  summary: 3 * 60 * 60,
  messages: 6 * 60 * 60,
  mentions: 24 * 60 * 60,
  security: 24 * 60 * 60,
  test: 10 * 60,
}

/** `security` (new sign-ins) and `test` can't be turned off. */
export type PushKind = NotificationKind | 'test' | 'security'

const isDuplicate = (error: unknown) =>
  (error as { code?: string; cause?: { code?: string } })?.code === 'ER_DUP_ENTRY' ||
  (error as { cause?: { code?: string } })?.cause?.code === 'ER_DUP_ENTRY'

/**
 * Sends one notification to every device of the given staff members who are
 * active and have this kind turned on. With a `key`, each person gets it at most
 * once (safe to call every minute). Returns the number of devices reached.
 * People in their quiet hours are skipped (and a keyed reminder is not marked
 * sent, so a summary still arrives when they end), unless `urgent` (a new lead).
 * Never throws: a failed push must not break the action that triggered it.
 */
export async function sendPush(
  userIds: Array<string | null | undefined>,
  payload: PushPayload,
  options: { kind: PushKind; key?: string; urgent?: boolean; now?: Date },
): Promise<number> {
  const send = sender()
  const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))]
  if (!send || ids.length === 0) return 0
  try {
    const people = await db
      .select({ id: users.id, prefs: users.notificationPrefs, quiet: users.quietHours })
      .from(users)
      .where(and(inArray(users.id, ids), eq(users.active, true)))
    const always = options.kind === 'test' || options.kind === 'security'
    const now = options.now ?? new Date()
    const wanted = people
      .filter((person) => always || resolvePrefs(person.prefs)[options.kind as NotificationKind])
      .filter((person) => always || options.urgent || !inQuietHours(person.quiet, now))
      .map((person) => person.id)
    if (wanted.length === 0) return 0
    const devices = await db.select().from(pushSubscriptions).where(inArray(pushSubscriptions.userId, wanted))
    let recipients = [...new Set(devices.map((device) => device.userId))]
    if (options.key) {
      const fresh: string[] = []
      for (const userId of recipients) {
        try {
          await db.insert(pushDeliveries).values({ userId, key: options.key })
          fresh.push(userId)
        } catch (error) {
          if (!isDuplicate(error)) throw error
        }
      }
      recipients = fresh
    }
    const body = JSON.stringify(payload)
    let reached = 0
    for (const device of devices.filter((item) => recipients.includes(item.userId))) {
      try {
        await send({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, body, {
          TTL: TTL_SECONDS[options.kind],
          urgency: options.kind === 'reminders' ? 'high' : 'normal',
        })
        reached++
        await db.update(pushSubscriptions).set({ lastSentAt: new Date() }).where(eq(pushSubscriptions.id, device.id))
        void recordServiceOk('push')
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode
        if (status === 404 || status === 410) {
          // The person turned notifications off or uninstalled the app: forget the device.
          await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, device.id))
        } else {
          logWarn('push', 'Notification not delivered', { subscriptionId: device.id, status: status ?? null })
          void recordServiceError('push', `A push service refused a notification${status ? ` (status ${status})` : ''}`)
        }
      }
    }
    return reached
  } catch (error) {
    logError('sendPush', error, { kind: options.kind })
    return 0
  }
}

/** Sends after the response, so saving a lead never waits for push services. */
export function pushLater(task: () => Promise<unknown>) {
  const run = () => task().catch((error) => logError('pushLater', error))
  try {
    after(run)
  } catch {
    // Outside a request (scripts, tests): send now.
    void run()
  }
}
