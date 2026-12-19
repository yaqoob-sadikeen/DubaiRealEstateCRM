import 'server-only'

import { and, eq, gt } from 'drizzle-orm'
import { cookies } from 'next/headers'
import { cache } from 'react'
import { db } from '@/db'
import { users, userSessions, type DbUser } from '@/db/schema'
import {
  FIREBASE_SESSION_COOKIE,
  isFirebaseServerConfigured,
  verifyAppSession,
} from '@/lib/firebase-admin'
import { MFA_COOKIE, mfaStateFor, type MfaState } from '@/lib/mfa'
import { hashSession, touchSession } from '@/lib/sessions'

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
 * The signed-in, active staff member for this request and whether they still
 * owe the two-step code (admins: src/lib/mfa.ts), or null. The session must
 * still be on record (user_sessions: src/lib/sessions.ts), so a device signed
 * out from elsewhere stops working at once. Cached per request.
 */
export const getSessionState = cache(
  async (): Promise<{ user: DbUser; mfa: MfaState; sessionCookie: string; sessionId: string } | null> => {
    const jar = await cookies()
    const sessionCookie = jar.get(FIREBASE_SESSION_COOKIE)?.value
    if (!sessionCookie || !isFirebaseServerConfigured()) return null
    try {
      // Also rejects sessions revoked in Firebase or disabled accounts.
      const decoded = await verifyAppSession(sessionCookie)
      const [row] = await db
        .select({ user: users, session: userSessions })
        .from(userSessions)
        .innerJoin(users, eq(users.id, userSessions.userId))
        .where(
          and(
            eq(userSessions.sessionHash, hashSession(sessionCookie)),
            eq(users.firebaseUid, decoded.uid),
            gt(userSessions.expiresAt, new Date()),
          ),
        )
        .limit(1)
      if (!row || !row.user.active) return null
      void touchSession(row.session)
      return {
        user: row.user,
        mfa: mfaStateFor(row.user, sessionCookie, jar.get(MFA_COOKIE)?.value),
        sessionCookie,
        sessionId: row.session.id,
      }
    } catch {
      return null
    }
  },
)

/**
 * The signed-in, active staff member for this request, or null — also null for
 * an admin who hasn't given their two-step code yet, so no data reaches them.
 * Cached per request so pages and actions can call it freely.
 */
export const getCurrentAppUser = cache(async (): Promise<DbUser | null> => {
  const state = await getSessionState()
  return state && state.mfa === 'ok' ? state.user : null
})
