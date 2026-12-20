import 'server-only'

// Signed-in devices (user_sessions): every sign-in gets a row, and the session
// cookie only works while that row exists. Signing out removes this device's
// row only; "Sign out all other devices" and the admin's "Sign out everywhere"
// remove the others. Only a SHA-256 hash of the cookie is stored.

import { createHash } from 'crypto'
import { and, eq, inArray, lt, ne } from 'drizzle-orm'
import { db } from '@/db'
import { pushSubscriptions, userSessions } from '@/db/schema'
import { FIREBASE_SESSION_MS } from '@/lib/firebase-admin'
import { deviceLabel } from '@/lib/notifications'

/** How often "last active" is written (not on every request). */
const TOUCH_MS = 5 * 60 * 1000

export const hashSession = (sessionCookie: string) => createHash('sha256').update(sessionCookie).digest('hex')

/** Records a new sign-in; also clears rows that have run out. */
export async function recordSession(
  userId: string,
  sessionCookie: string,
  userAgent: string,
  ip: string | null,
  device: { isNew: boolean; deviceId: string | null } = { isNew: false, deviceId: null },
) {
  const now = new Date()
  await db.delete(userSessions).where(lt(userSessions.expiresAt, now))
  const id = crypto.randomUUID()
  await db.insert(userSessions).values({
    id,
    userId,
    sessionHash: hashSession(sessionCookie),
    device: deviceLabel(userAgent).slice(0, 120) || 'Browser',
    ip: ip?.slice(0, 45) || null,
    lastSeenAt: now,
    expiresAt: new Date(now.getTime() + FIREBASE_SESSION_MS),
    newDevice: device.isNew,
    knownDeviceId: device.deviceId,
  })
  return id
}

export type SessionRow = typeof userSessions.$inferSelect

/** Notes that the device was used, at most every few minutes. Never throws. */
export async function touchSession(row: SessionRow) {
  if (Date.now() - row.lastSeenAt.getTime() < TOUCH_MS) return
  try {
    await db.update(userSessions).set({ lastSeenAt: new Date() }).where(eq(userSessions.id, row.id))
  } catch {
    // Only "last active" is affected.
  }
}

/**
 * Ends sessions and stops the notifications of the devices they registered.
 * `which`: one session id, everyone of a person, or a person's except one.
 */
export async function endSessions(
  which: { sessionId: string; userId: string } | { userId: string; except?: string },
): Promise<number> {
  const where =
    'sessionId' in which
      ? and(eq(userSessions.id, which.sessionId), eq(userSessions.userId, which.userId))
      : which.except
        ? and(eq(userSessions.userId, which.userId), ne(userSessions.id, which.except))
        : eq(userSessions.userId, which.userId)
  const rows = await db.select({ id: userSessions.id }).from(userSessions).where(where)
  if (!rows.length) return 0
  const ids = rows.map((row) => row.id)
  await db.transaction(async (tx) => {
    await tx.delete(pushSubscriptions).where(inArray(pushSubscriptions.sessionId, ids))
    await tx.delete(userSessions).where(inArray(userSessions.id, ids))
  })
  return ids.length
}

/** Signing out on this device: its row goes, so a copied cookie stops working. */
export async function endSessionByCookie(sessionCookie: string) {
  await db.delete(userSessions).where(eq(userSessions.sessionHash, hashSession(sessionCookie)))
}
