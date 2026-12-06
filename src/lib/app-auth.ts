import 'server-only'

import { eq } from 'drizzle-orm'
import { cookies } from 'next/headers'
import { cache } from 'react'
import { db } from '@/db'
import { users, type DbUser } from '@/db/schema'
import {
  FIREBASE_SESSION_COOKIE,
  isFirebaseServerConfigured,
  verifyAppSession,
} from '@/lib/firebase-admin'

/** Options for the httpOnly session cookie set after a Firebase sign-in. */
export const sessionCookieOptions = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge: 8 * 60 * 60,
}

export type StaffLookup =
  | { status: 'ok'; user: DbUser }
  | { status: 'none' }
  /** The email belongs to a staff record already linked to a different Firebase account. */
  | { status: 'conflict' }

/**
 * Finds the staff record for a Firebase identity: first by Firebase user id,
 * then by verified email (an admin may have added the person before their first
 * sign-in). A match by email is linked to the Firebase user id for next time.
 */
export async function findStaffForIdentity(uid: string, email: string): Promise<StaffLookup> {
  const [byUid] = await db.select().from(users).where(eq(users.firebaseUid, uid)).limit(1)
  if (byUid) return { status: 'ok', user: byUid }

  const [byEmail] = await db
    .select()
    .from(users)
    .where(eq(users.email, email.trim().toLowerCase()))
    .limit(1)
  if (!byEmail) return { status: 'none' }
  if (byEmail.firebaseUid && byEmail.firebaseUid !== uid) return { status: 'conflict' }

  await db.update(users).set({ firebaseUid: uid }).where(eq(users.id, byEmail.id))
  return { status: 'ok', user: { ...byEmail, firebaseUid: uid } }
}

/**
 * Records a new self sign-up as an inactive Agent with no team. They see
 * nothing until an admin activates the account on the Team page.
 */
export async function createPendingStaff(uid: string, name: string, email: string) {
  await db.insert(users).values({
    firebaseUid: uid,
    email: email.trim().toLowerCase(),
    name: name.trim().slice(0, 120) || email,
    role: 'agent',
    active: false,
  })
}

/**
 * The signed-in, active staff member for this request, or null. Cached per
 * request so pages and actions can call it freely.
 */
export const getCurrentAppUser = cache(async (): Promise<DbUser | null> => {
  const sessionCookie = (await cookies()).get(FIREBASE_SESSION_COOKIE)?.value
  if (!sessionCookie || !isFirebaseServerConfigured()) return null
  try {
    // Also rejects sessions revoked at sign-out or disabled in Firebase.
    const decoded = await verifyAppSession(sessionCookie)
    const [user] = await db.select().from(users).where(eq(users.firebaseUid, decoded.uid)).limit(1)
    return user && user.active ? user : null
  } catch {
    return null
  }
})
