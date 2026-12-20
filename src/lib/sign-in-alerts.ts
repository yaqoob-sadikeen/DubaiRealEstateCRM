import 'server-only'

// "New sign-in to your account": each browser gets a long-lived random cookie
// (only its SHA-256 is stored, in known_devices). A sign-in from a browser the
// person hasn't used before sends them a push notification and an email with a
// link to Settings → Security, where "This wasn't me" signs that device out.
// The very first browser someone uses is not announced.

import { createHash, randomBytes } from 'crypto'
import { and, count, eq } from 'drizzle-orm'
import { db } from '@/db'
import { knownDevices, type DbUser } from '@/db/schema'
import { formatDateTime } from '@/lib/dubai-time'
import { emailConfigured, sendEmail } from '@/lib/email'
import { logError } from '@/lib/log'
import { deviceLabel, messages, securityUrl } from '@/lib/notifications'
import { pushLater, sendPush } from '@/lib/push'

export const DEVICE_COOKIE = 'svish-device'
/** About 400 days, the longest browsers keep a cookie. */
export const DEVICE_COOKIE_MAX_AGE = 400 * 24 * 60 * 60

const TOKEN = /^[A-Za-z0-9_-]{43}$/

const hashDevice = (token: string) => createHash('sha256').update(token).digest('hex')

export const deviceCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
  maxAge: DEVICE_COOKIE_MAX_AGE,
}

/**
 * Recognises this browser for the person signing in. Returns the cookie value to
 * (re)set and whether it is a browser they haven't used before.
 */
export async function recogniseDevice(
  userId: string,
  cookieValue: string | undefined,
  userAgent: string,
  now: Date = new Date(),
): Promise<{ token: string; isNew: boolean; deviceId: string }> {
  const token = cookieValue && TOKEN.test(cookieValue) ? cookieValue : randomBytes(32).toString('base64url')
  const deviceHash = hashDevice(token)
  const device = deviceLabel(userAgent).slice(0, 120) || 'Browser'
  const [known] = await db
    .select({ id: knownDevices.id })
    .from(knownDevices)
    .where(and(eq(knownDevices.userId, userId), eq(knownDevices.deviceHash, deviceHash)))
    .limit(1)
  if (known) {
    await db.update(knownDevices).set({ lastSeenAt: now, device }).where(eq(knownDevices.id, known.id))
    return { token, isNew: false, deviceId: known.id }
  }
  const [{ value: before }] = await db.select({ value: count() }).from(knownDevices).where(eq(knownDevices.userId, userId))
  const deviceId = crypto.randomUUID()
  await db.insert(knownDevices).values({ id: deviceId, userId, deviceHash, device, lastSeenAt: now })
  return { token, isNew: Number(before) > 0, deviceId }
}

/** The email about a new sign-in (plain text; no client data). */
export function newSignInEmail(input: { name: string; device: string; at: Date; ip: string | null; link: string }) {
  const first = input.name.trim().split(/\s+/)[0] || 'there'
  return {
    subject: 'New sign-in to your Svish Realty CRM account',
    text: [
      `Hello ${first},`,
      '',
      'Your CRM account was just signed in to on a device or browser you haven’t used before:',
      '',
      `Device: ${input.device}`,
      `When: ${formatDateTime(input.at)} (Dubai time)`,
      input.ip ? `Internet address: ${input.ip}` : '',
      '',
      'If this was you, there’s nothing to do.',
      '',
      `If it wasn’t you, open this link and choose “This wasn’t me” to sign that device out, then change your password straight away:`,
      input.link,
      '',
      'Svish Realty CRM',
    ]
      .filter((line, index, all) => line !== '' || all[index - 1] !== '')
      .join('\n'),
  }
}

/** Tells the person about a sign-in on a new device: push to their other devices, and email. Never throws. */
export function alertNewSignIn(
  user: Pick<DbUser, 'id' | 'name' | 'email'>,
  session: { id: string; device: string; at: Date; ip: string | null },
  origin: string,
) {
  pushLater(() => sendPush([user.id], messages.newSignIn(session), { kind: 'security' }))
  if (!emailConfigured()) return
  pushLater(async () => {
    try {
      const mail = newSignInEmail({ ...session, name: user.name, link: `${origin}${securityUrl(session.id)}` })
      await sendEmail({ to: user.email, subject: mail.subject, text: mail.text, fromName: '' })
    } catch (error) {
      logError('alertNewSignIn', error, { userId: user.id })
    }
  })
}
